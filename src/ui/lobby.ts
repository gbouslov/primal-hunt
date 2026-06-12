// Lobby — title screen, species pick, party create/join, roster, ready/start.
// Self-contained overlay: appends itself to <body>, removes itself on start.
// The stylesheet import below is injected as a <style> tag by Vite — no
// index.html changes needed (typed via lobby.css.d.ts shim).

import './lobby.css';
import { NetRoom, selfId } from '../net/room';
import { previewTeams } from '../net/protocol';
import type { LobbyMember, LobbyMsg, PlayerProfile, Species } from '../net/protocol';

export type Session = { net: NetRoom | null; self: PlayerProfile };

const SPECIES: Record<Species, { title: string; tag: string; blurb: string }> = {
  sapiens: {
    title: 'HOMO SAPIENS', tag: 'LEAN · FAST',
    blurb: 'Long strides, longer throws. Outpace the herd and strike from afar.',
  },
  neanderthal: {
    title: 'NEANDERTHAL', tag: 'STOCKY · STRONG',
    blurb: 'Built like the glacier. Hits harder, shrugs off cold and tusks alike.',
  },
};

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I/L/O — unambiguous on screen
const randomCode = (): string =>
  Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('');

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string, text?: string,
): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export class Lobby {
  private readonly root = el('div', 'ph-lobby');
  private species: Species = 'sapiens';
  private hunterName = '';
  private net: NetRoom | null = null;
  private readonly members = new Map<string, LobbyMember>();
  private ready = false;
  private started = false;
  private roster: HTMLDivElement | null = null;
  private partyFoot: HTMLDivElement | null = null;

  constructor(private readonly onStart: (session: Session) => void) {
    document.body.append(this.root);
    this.renderTitle();
  }

  private profile(): PlayerProfile {
    return { id: selfId, name: this.hunterName.trim().slice(0, 14) || 'Nameless', species: this.species };
  }

  private selfMember(): LobbyMember { return { ...this.profile(), ready: this.ready }; }

  // ---- title screen ----

  private renderTitle(): void {
    this.root.innerHTML = '';
    const panel = el('div', 'ph-panel');
    panel.append(el('div', 'ph-kicker', 'THE ICE AGE · 40,000 BC'));
    panel.append(el('h1', 'ph-title', 'PRIMAL HUNT'));
    panel.append(el('div', 'ph-rule'));

    const name = el('input', 'ph-input ph-name');
    name.placeholder = 'YOUR HUNTER NAME';
    name.maxLength = 14;
    name.value = this.hunterName;
    name.oninput = () => { this.hunterName = name.value; };
    panel.append(name);

    const cards = el('div', 'ph-cards');
    (Object.keys(SPECIES) as Species[]).forEach((sp) => {
      const c = el('button', `ph-card${this.species === sp ? ' is-picked' : ''}`);
      c.append(el('div', 'ph-card-title', SPECIES[sp].title));
      c.append(el('div', 'ph-card-tag', SPECIES[sp].tag));
      c.append(el('div', 'ph-card-blurb', SPECIES[sp].blurb));
      c.onclick = () => { this.species = sp; this.renderTitle(); };
      cards.append(c);
    });
    panel.append(cards);

    const solo = el('button', 'ph-btn ph-btn-primary', 'HUNT ALONE');
    solo.onclick = () => this.begin(null);
    const create = el('button', 'ph-btn', 'CREATE PARTY');
    create.onclick = () => this.enterParty(randomCode());

    const joinRow = el('div', 'ph-join-row');
    const code = el('input', 'ph-input ph-code-input');
    code.placeholder = 'CODE';
    code.maxLength = 4;
    code.oninput = () => { code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''); };
    const join = el('button', 'ph-btn', 'JOIN PARTY');
    const tryJoin = (): void => {
      if (code.value.length !== 4) { this.flash('PARTY CODE IS 4 LETTERS'); return; }
      this.enterParty(code.value);
    };
    join.onclick = tryJoin;
    code.onkeydown = (e) => { if (e.key === 'Enter') tryJoin(); };
    joinRow.append(code, join);

    const actions = el('div', 'ph-actions');
    actions.append(solo, create, joinRow);
    panel.append(actions);
    panel.append(el('div', 'ph-flash'));
    panel.append(el('div', 'ph-foot', '2–8 HUNTERS · SAME SPECIES = ONE TRIBE · MIXED = RIVAL TRIBES'));
    this.root.append(panel);
  }

  private flash(msg: string): void {
    const f = this.root.querySelector('.ph-flash');
    if (f) { f.textContent = msg; f.classList.add('is-on'); }
  }

  // ---- party screen ----

  private enterParty(code: string): void {
    const net = new NetRoom(code);
    this.net = net;
    this.ready = false;
    this.members.clear();
    this.members.set(selfId, this.selfMember());

    net.onPeerJoin = (id) => { net.sendLobby({ kind: 'hello', member: this.selfMember() }, id); this.renderRoster(); };
    net.onPeerLeave = (id) => { this.members.delete(id); this.renderRoster(); };
    net.onHostChange = () => this.renderRoster();
    net.onLobby((msg, from) => this.handleLobby(msg, from));
    this.renderParty();
  }

  private handleLobby(msg: LobbyMsg, from: string): void {
    if (msg.kind === 'start') { if (!this.started) this.begin(this.net); return; }
    if (msg.kind !== 'hello' && msg.kind !== 'update') return; // pstate is in-game traffic
    this.members.set(from, { ...msg.member, id: from }); // peer id is authoritative
    this.renderRoster();
  }

  private renderParty(): void {
    if (!this.net) return;
    this.root.innerHTML = '';
    const panel = el('div', 'ph-panel');
    panel.append(el('div', 'ph-kicker', 'HUNTING PARTY · SHARE THIS CODE'));
    const code = el('div', 'ph-code');
    for (const ch of this.net.code) code.append(el('span', 'ph-code-letter', ch));
    panel.append(code, el('div', 'ph-rule'));

    this.roster = el('div', 'ph-roster');
    panel.append(this.roster);

    const actions = el('div', 'ph-actions');
    const ready = el('button', 'ph-btn', 'READY');
    ready.onclick = () => {
      this.ready = !this.ready;
      this.members.set(selfId, this.selfMember());
      this.net?.sendLobby({ kind: 'update', member: this.selfMember() });
      ready.classList.toggle('is-ready', this.ready);
      ready.textContent = this.ready ? 'READY ✓' : 'READY';
      this.renderRoster();
    };
    const start = el('button', 'ph-btn ph-btn-primary ph-start', 'BEGIN HUNT');
    start.onclick = () => {
      if (!this.net?.isHost) return;
      this.net.sendLobby({ kind: 'start', seed: Date.now() });
      this.begin(this.net);
    };
    const leave = el('button', 'ph-btn ph-btn-quiet', 'LEAVE');
    leave.onclick = () => {
      void this.net?.leave();
      this.net = null;
      this.renderTitle();
    };
    actions.append(ready, start, leave);
    panel.append(actions);
    this.partyFoot = el('div', 'ph-foot');
    panel.append(this.partyFoot);
    this.root.append(panel);
    this.renderRoster();
  }

  private renderRoster(): void {
    if (!this.roster || !this.net) return;
    const all = [...this.members.values()];
    const teams = previewTeams(all);
    this.roster.innerHTML = '';
    this.roster.append(el('div', `ph-team-mode${teams.coop ? '' : ' is-rivals'}`,
      teams.coop ? 'ONE TRIBE — HUNT TOGETHER' : 'RIVAL TRIBES — MOST MEAT WINS'));

    const cols = el('div', 'ph-team-cols');
    for (const sp of ['sapiens', 'neanderthal'] as const) {
      const list = sp === 'sapiens' ? teams.sapiens : teams.neanderthal;
      if (list.length === 0) continue;
      const col = el('div', 'ph-team-col');
      col.append(el('div', 'ph-team-head', SPECIES[sp].title));
      for (const m of list) {
        const row = el('div', 'ph-member');
        row.append(el('span', 'ph-member-name', m.name + (m.id === selfId ? ' (YOU)' : '')));
        if (m.id === this.net.host) row.append(el('span', 'ph-member-host', 'LEADER'));
        row.append(el('span', `ph-member-ready${m.ready ? ' is-on' : ''}`, m.ready ? 'READY' : '—'));
        col.append(row);
      }
      cols.append(col);
    }
    this.roster.append(cols);

    const start = this.root.querySelector<HTMLButtonElement>('.ph-start');
    if (start) start.style.display = this.net.isHost ? '' : 'none';
    if (this.partyFoot) {
      const readyCount = all.filter((m) => m.ready).length;
      this.partyFoot.textContent = this.net.isHost
        ? `${all.length} HUNTER${all.length === 1 ? '' : 'S'} · ${readyCount} READY · YOU LEAD THE HUNT`
        : `${all.length} HUNTER${all.length === 1 ? '' : 'S'} · ${readyCount} READY · WAITING FOR THE LEADER`;
    }
  }

  private begin(net: NetRoom | null): void {
    if (this.started) return;
    this.started = true;
    this.root.remove();
    this.onStart({ net, self: this.profile() });
  }
}

/** Full-screen "host disconnected" overlay; game loop calls this on host loss. */
export function showHostLostOverlay(): void {
  if (document.querySelector('.ph-hostlost')) return;
  const o = el('div', 'ph-lobby ph-hostlost');
  const p = el('div', 'ph-panel');
  p.append(el('div', 'ph-kicker', 'THE FIRE HAS GONE OUT'));
  p.append(el('h1', 'ph-title ph-title-sm', 'HUNT LEADER LOST'));
  p.append(el('div', 'ph-card-blurb ph-center', 'The leader has vanished into the blizzard. The tribe scatters.'));
  const b = el('button', 'ph-btn ph-btn-primary', 'RETURN TO CAMP');
  b.onclick = () => location.reload();
  p.append(b);
  o.append(p);
  document.body.append(o);
}
