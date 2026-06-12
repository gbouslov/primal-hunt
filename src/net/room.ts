// NetRoom — Trystero (v0.25, nostr strategy) wrapper for Primal Hunt.
// Host-authoritative: lexicographically smallest peer id is the host.
// Solo play never constructs a NetRoom; the game treats net === null as
// "host with zero peers", so all logic runs identically either way.

import { joinRoom, selfId } from 'trystero';
import type { MessageAction, Room } from 'trystero';
import {
  decodeInput, encodeInput,
  type ActMsg, type HitMsg, type InputCmd, type InputWire, type LobbyMsg, type PingMsg,
  type PlayerState, type Snapshot,
} from './protocol';

const APP_ID = 'primal-hunt-v1';

export { selfId };

export class NetRoom {
  readonly code: string;
  readonly selfId: string = selfId;

  /** Assign to be notified; NetRoom keeps its own internal bookkeeping regardless. */
  onPeerJoin: ((peerId: string) => void) | null = null;
  onPeerLeave: ((peerId: string) => void) | null = null;
  onHostChange: ((hostId: string, prevHostId: string) => void) | null = null;

  private readonly room: Room;
  private readonly peerSet = new Set<string>();
  private hostId: string = selfId; // alone = you are the host
  private readonly inputAct: MessageAction<InputWire>;
  private readonly snapAct: MessageAction<Snapshot>;
  private readonly lobbyAct: MessageAction<LobbyMsg>;
  private readonly pingAct: MessageAction<PingMsg>;
  private readonly hitAct: MessageAction<HitMsg>;
  private readonly actAct: MessageAction<ActMsg>;

  constructor(code: string) {
    this.code = code.toUpperCase();
    this.room = joinRoom({ appId: APP_ID }, `ph-${this.code}`);
    this.inputAct = this.room.makeAction<InputWire>('input');
    this.snapAct = this.room.makeAction<Snapshot>('snap');
    this.lobbyAct = this.room.makeAction<LobbyMsg>('lobby');
    this.pingAct = this.room.makeAction<PingMsg>('ping');
    this.hitAct = this.room.makeAction<HitMsg>('hit');
    this.actAct = this.room.makeAction<ActMsg>('act');

    this.room.onPeerJoin = (peerId) => {
      this.peerSet.add(peerId);
      this.electHost();
      this.onPeerJoin?.(peerId);
    };
    this.room.onPeerLeave = (peerId) => {
      this.peerSet.delete(peerId);
      this.electHost();
      this.onPeerLeave?.(peerId);
    };
  }

  get isHost(): boolean { return this.hostId === selfId; }
  get host(): string { return this.hostId; }
  get peers(): string[] { return [...this.peerSet]; }
  get playerCount(): number { return this.peerSet.size + 1; }

  /** Client → host. No-op while we are the host (local input is applied directly). */
  sendInput(cmd: InputCmd): void {
    if (!this.isHost) void this.inputAct.send(encodeInput(cmd), { target: this.hostId });
  }

  onInput(cb: (cmd: InputCmd, from: string) => void): void {
    this.inputAct.onMessage = (data, { peerId }) => cb(decodeInput(data), peerId);
  }

  /** Host → all clients (or one peer, e.g. full state for a late joiner). */
  sendSnapshot(snap: Snapshot, target?: string): void {
    void this.snapAct.send(snap, target ? { target } : undefined);
  }

  onSnapshot(cb: (snap: Snapshot, from: string) => void): void {
    this.snapAct.onMessage = (data, { peerId }) => cb(data, peerId);
  }

  sendLobby(msg: LobbyMsg, target?: string): void {
    void this.lobbyAct.send(msg, target ? { target } : undefined);
  }

  onLobby(cb: (msg: LobbyMsg, from: string) => void): void {
    this.lobbyAct.onMessage = (data, { peerId }) => cb(data, peerId);
  }

  /** Guest → host spear-hit claim. No-op while host (apply damage directly). */
  sendHit(hit: HitMsg): void {
    if (!this.isHost) void this.hitAct.send(hit, { target: this.hostId });
  }

  onHit(cb: (hit: HitMsg, from: string) => void): void {
    this.hitAct.onMessage = (data, { peerId }) => cb(data, peerId);
  }

  /** Guest → host gameplay request (feed / butcher). No-op while host (apply locally). */
  sendAct(act: ActMsg): void {
    if (!this.isHost) void this.actAct.send(act, { target: this.hostId });
  }

  onAct(cb: (act: ActMsg, from: string) => void): void {
    this.actAct.onMessage = (data, { peerId }) => cb(data, peerId);
  }

  sendPing(ping: PingMsg): void { void this.pingAct.send(ping); }

  onPing(cb: (ping: PingMsg, from: string) => void): void {
    this.pingAct.onMessage = (data, { peerId }) => cb(data, peerId);
  }

  /** Round-trip latency to a connected peer, in ms. */
  latency(peerId: string): Promise<number> { return this.room.ping(peerId); }

  leave(): Promise<void> { return this.room.leave(); }

  private electHost(): void {
    let low = selfId;
    for (const id of this.peerSet) if (id < low) low = id;
    if (low !== this.hostId) {
      const prev = this.hostId;
      this.hostId = low;
      this.onHostChange?.(low, prev);
    }
  }
}

// ---- interpolation ----

const INTERP_DELAY = 0.12; // seconds of buffering behind the newest snapshot
const KEEP_SECONDS = 2;

type Timed = { t: number; s: PlayerState };

/** Shortest-arc yaw interpolation. */
export const lerpYaw = (a: number, b: number, k: number): number => {
  const TAU = Math.PI * 2;
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * k;
};

/**
 * Buffers remote PlayerStates and samples them 120ms in the past so motion
 * stays smooth across 15Hz snapshots. push() with the snapshot's host time;
 * sample() with your estimate of current host time (last received t + local
 * elapsed since receipt is plenty).
 */
export class RemotePlayerBuffer {
  private readonly buf: Timed[] = [];

  push(state: PlayerState, t: number): void {
    const last = this.buf[this.buf.length - 1];
    if (last && t <= last.t) return; // drop stale / duplicate
    this.buf.push({ t, s: state });
    while (this.buf.length > 2 && this.buf[0].t < t - KEEP_SECONDS) this.buf.shift();
  }

  sample(renderT: number): PlayerState | null {
    const n = this.buf.length;
    if (n === 0) return null;
    const t = renderT - INTERP_DELAY;
    if (t <= this.buf[0].t) return this.buf[0].s;
    if (t >= this.buf[n - 1].t) return this.buf[n - 1].s;
    let i = n - 2;
    while (i > 0 && this.buf[i].t > t) i--;
    const a = this.buf[i], b = this.buf[i + 1];
    const k = (t - a.t) / (b.t - a.t || 1e-6);
    return {
      ...b.s, // id, species, name, anim from the newer state
      x: a.s.x + (b.s.x - a.s.x) * k,
      y: a.s.y + (b.s.y - a.s.y) * k,
      z: a.s.z + (b.s.z - a.s.z) * k,
      pitch: a.s.pitch + (b.s.pitch - a.s.pitch) * k,
      yaw: lerpYaw(a.s.yaw, b.s.yaw, k),
    };
  }
}
