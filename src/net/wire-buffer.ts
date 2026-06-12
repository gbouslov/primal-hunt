// Per-animal snapshot interpolation buffer — split out of sync.ts (300-line
// budget) during the net-gaps pass. Behavior unchanged.

import { lerpYaw } from './room';
import type { AnimalWire } from './protocol';

const INTERP_DELAY = 0.12; // render this far behind the newest snapshot
const KEEP_SECONDS = 2;

/** Decoded interpolation sample of one AnimalWire. */
export type SampledWire = {
  id: number; kindIdx: number;
  x: number; z: number; yaw: number; speed01: number; hp: number;
};

/**
 * Generic per-animal interpolation buffer (RemotePlayerBuffer pattern for
 * AnimalWire tuples). push() with the snapshot's host time; sample() with your
 * estimate of current host time. Lerps x/z/speed01, shortest-arc yaw; hp and
 * kind snap to the newer wire (no fractional health).
 */
export class WireBuffer {
  private readonly buf: { t: number; w: AnimalWire }[] = [];

  push(w: AnimalWire, t: number): void {
    const last = this.buf[this.buf.length - 1];
    if (last && t <= last.t) return; // drop stale / duplicate
    this.buf.push({ t, w });
    while (this.buf.length > 2 && this.buf[0].t < t - KEEP_SECONDS) this.buf.shift();
  }

  sample(renderT: number): SampledWire | null {
    const n = this.buf.length;
    if (n === 0) return null;
    const t = renderT - INTERP_DELAY;
    if (t <= this.buf[0].t) return toSample(this.buf[0].w);
    if (t >= this.buf[n - 1].t) return toSample(this.buf[n - 1].w);
    let i = n - 2;
    while (i > 0 && this.buf[i].t > t) i--;
    const a = this.buf[i].w, b = this.buf[i + 1].w;
    const k = (t - this.buf[i].t) / (this.buf[i + 1].t - this.buf[i].t || 1e-6);
    return {
      id: b[0], kindIdx: b[1], hp: b[6],
      x: a[2] + (b[2] - a[2]) * k,
      z: a[3] + (b[3] - a[3]) * k,
      yaw: lerpYaw(a[4], b[4], k),
      speed01: a[5] + (b[5] - a[5]) * k,
    };
  }
}

const toSample = (w: AnimalWire): SampledWire => ({
  id: w[0], kindIdx: w[1], x: w[2], z: w[3], yaw: w[4], speed01: w[5], hp: w[6],
});
