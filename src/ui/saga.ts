// SAGA CARD — end-of-round cave-painting recap (GAME-DESIGN.md §4). The brothers'
// bragging artifact: feast tier, kills, best throw, spears lost, longest chase, and
// one auto-picked "saga line". Pure DOM + inline SVG ochre stick-figures (no assets,
// no three.js). Palette per ART-DIRECTION: bone #e8dfc8, ochre #b8742f, charcoal
// #14181d, with a darker ochre #8a4f22 and ash #6b7480.
//
// Mount from the orchestrator on session 'roundEnd' (see INTEGRATION-feast.md). The
// PLAY AGAIN button is a callback the orchestrator wires (e.g. location.reload()).
// z-index 950: above the HUD (900) so it crowns the round.

import type { RoundResult, SagaStats } from '../game/session';

const OCHRE = '#b8742f';
const OCHRE_DK = '#8a4f22';
const BONE = '#e8dfc8';

const CSS = `
.ph-saga{position:fixed;inset:0;z-index:950;display:grid;place-items:center;font-family:'Avenir Next Condensed','Arial Narrow','Helvetica Neue',sans-serif;letter-spacing:.04em;color:${BONE};background:radial-gradient(circle at 50% 38%,rgba(28,22,16,.82),rgba(8,7,6,.94));opacity:0;transition:opacity .8s}
.ph-saga.is-in{opacity:1}
.ph-saga-card{position:relative;width:min(620px,calc(100vw - 40px));padding:30px 38px 26px;background:linear-gradient(168deg,#2a231a,#191410);border:1px solid rgba(184,116,47,.35);outline:1px solid rgba(0,0,0,.6);outline-offset:5px;box-shadow:0 36px 90px rgba(0,0,0,.75),inset 0 0 60px rgba(184,116,47,.06)}
.ph-saga-card::before{content:'';position:absolute;inset:7px;border:1px solid rgba(232,223,200,.07);pointer-events:none}
.ph-saga-kicker{font-size:11px;letter-spacing:.5em;color:#9a8a6e;text-align:center}
.ph-saga-tier{margin:8px 0 2px;font-size:34px;font-weight:800;letter-spacing:.14em;text-align:center;color:${BONE};text-shadow:0 2px 18px rgba(184,116,47,.45)}
.ph-saga-tier.t0{color:#b9b1a0}
.ph-saga-sub{font-size:11px;letter-spacing:.34em;text-align:center;color:#c79a63}
.ph-saga-fig{display:flex;justify-content:center;gap:14px;margin:16px 0 6px;min-height:64px;align-items:flex-end}
.ph-saga-rule{height:2px;margin:14px auto 16px;width:78%;background:linear-gradient(90deg,transparent,${OCHRE_DK} 16%,${OCHRE} 50%,${OCHRE_DK} 84%,transparent)}
.ph-saga-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 30px}
.ph-saga-row{display:flex;justify-content:space-between;gap:12px;font-size:13px;letter-spacing:.12em;padding:5px 0;border-bottom:1px solid rgba(232,223,200,.07)}
.ph-saga-row span{color:#bdb39c}
.ph-saga-row b{color:#e0a35c;font-weight:700;letter-spacing:.08em;white-space:nowrap}
.ph-saga-line{margin:18px 4px 6px;text-align:center;font-size:14px;font-style:italic;letter-spacing:.06em;line-height:1.6;color:${BONE}}
.ph-saga-line em{color:#e0a35c;font-style:italic}
.ph-saga-line .lbl{display:block;font-style:normal;font-size:9px;letter-spacing:.42em;color:#8d7c60;margin-bottom:6px}
.ph-saga-btn{display:block;margin:22px auto 2px;padding:11px 30px;background:linear-gradient(180deg,${OCHRE},${OCHRE_DK});border:1px solid rgba(232,223,200,.3);color:#fff4e2;font-size:13px;font-weight:700;letter-spacing:.28em;cursor:pointer;transition:filter .15s,transform .1s}
.ph-saga-btn:hover{filter:brightness(1.12)}
.ph-saga-btn:active{transform:translateY(1px)}
`;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string, text?: string,
): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/** One ochre stick-figure hunter (raised-spear silhouette), as an inline SVG. */
const stickHunter = (h = 60): SVGSVGElement => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 40 64');
  svg.setAttribute('height', String(h));
  svg.setAttribute('width', String((h * 40) / 64));
  // hand-painted-ish: head, body, legs, throwing arm + spear. ochre stroke.
  const paths = [
    'M20 6 a4 4 0 1 0 0.1 0',          // head
    'M20 12 L20 36',                    // torso
    'M20 36 L13 56',                    // left leg
    'M20 36 L27 54',                    // right leg
    'M20 18 L9 12',                     // back arm
    'M20 18 L33 9',                     // throwing arm
    'M37 4 L26 13',                     // spear shaft
  ];
  for (const d of paths) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    p.setAttribute('stroke', OCHRE);
    p.setAttribute('stroke-width', '3.2');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('fill', 'none');
    svg.append(p);
  }
  return svg;
};

/** Pick the single most evocative saga line from the round's stats. */
const sagaLine = (s: SagaStats, tier: number): { lbl: string; html: string } => {
  const lost = s.spearsLost;
  const chase = Math.round(s.longestChaseS);
  const best = Math.round(s.bestThrowM);
  // Priority: the rarest/funniest beat first.
  if (tier >= 4) return { lbl: 'THE TRIBE REMEMBERS', html: 'the night the fire <em>roared to the stars</em>' };
  if (s.mammoths >= 2) return { lbl: 'THE TRIBE REMEMBERS', html: `the day <em>${s.mammoths} mammoths</em> fell to the spear` };
  if (best >= 30) return { lbl: 'THE TRIBE REMEMBERS', html: `the throw that flew <em>${best} paces</em> and struck true` };
  if (chase >= 12) return { lbl: 'THE TRIBE REMEMBERS', html: `the <em>long chase at dusk</em> — ${chase} breathless seconds` };
  if (lost >= 4) return { lbl: 'THE ELDERS MUTTER', html: `the hunter who scattered <em>${lost} spears</em> across the steppe` };
  if (s.mammoths >= 1) return { lbl: 'THE TRIBE REMEMBERS', html: 'the first mammoth brought down at the fire-side' };
  if (s.hits >= 1) return { lbl: 'THE TRIBE REMEMBERS', html: 'first blood on the steppe — the hunt had begun' };
  return { lbl: 'THE ELDERS SIGH', html: 'a <em>lean night</em> — the fire burned low, and waited' };
};

export type SagaOpts = {
  result: RoundResult;
  /** PLAY AGAIN — orchestrator-wired (e.g. () => location.reload()). */
  onPlayAgain: () => void;
};

export class SagaCard {
  private readonly root = el('div', 'ph-saga');

  constructor(opts: SagaOpts) {
    if (!document.getElementById('ph-saga-style')) {
      const st = el('style');
      st.id = 'ph-saga-style';
      st.textContent = CSS;
      document.head.append(st);
    }
    this.root.append(this.build(opts));
    document.body.append(this.root);
    requestAnimationFrame(() => this.root.classList.add('is-in'));
  }

  private build({ result, onPlayAgain }: SagaOpts): HTMLDivElement {
    const r = result;
    const s = r.saga;
    const tier = r.feastTier;
    const card = el('div', 'ph-saga-card');

    card.append(el('div', 'ph-saga-kicker', 'THE TRIBE FEASTS'));
    const tierEl = el('div', `ph-saga-tier t${tier.tier}`, tier.label);
    card.append(tierEl);
    const sub = r.mode === 'versus'
      ? (r.winner === 'tie' ? 'THE FIRES BURN EQUAL'
        : `${r.winner === 'sapiens' ? 'HOMO SAPIENS' : 'NEANDERTHAL'} FEAST GREATER`)
      : `FEAST METER ${Math.round(s.feast)} / 100`;
    card.append(el('div', 'ph-saga-sub', sub));

    // A small band of stick-figures — one per mammoth (min 1, cap 5).
    const figs = el('div', 'ph-saga-fig');
    const n = Math.max(1, Math.min(5, s.mammoths || 1));
    for (let i = 0; i < n; i++) figs.append(stickHunter(48 + (i === Math.floor(n / 2) ? 14 : 0)));
    card.append(figs);
    card.append(el('div', 'ph-saga-rule'));

    const grid = el('div', 'ph-saga-grid');
    const rows: Array<[string, string]> = [
      ['MAMMOTHS TAKEN', String(s.mammoths)],
      ['DEER TAKEN', String(s.deer)],
      ['WOLVES TAKEN', String(s.wolves)],
      ['BEST THROW', s.bestThrowM > 0 ? `${Math.round(s.bestThrowM)} M` : '—'],
      ['SPEARS LOST', String(s.spearsLost)],
      ['LONGEST CHASE', s.longestChaseS > 0 ? `${Math.round(s.longestChaseS)} S` : '—'],
    ];
    for (const [k, v] of rows) {
      const row = el('div', 'ph-saga-row');
      row.append(el('span', undefined, k), el('b', undefined, v));
      grid.append(row);
    }
    card.append(grid);

    const line = sagaLine(s, tier.tier);
    const lineEl = el('div', 'ph-saga-line');
    lineEl.append(el('span', 'lbl', line.lbl));
    const body = document.createElement('span');
    body.innerHTML = `“${line.html}”`;
    lineEl.append(body);
    card.append(lineEl);

    const btn = el('button', 'ph-saga-btn', 'PLAY AGAIN');
    btn.onclick = onPlayAgain;
    card.append(btn);
    return card;
  }

  dispose(): void { this.root.remove(); }
}
