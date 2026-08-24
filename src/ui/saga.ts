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
import { DEFAULT_WORLD_ID } from '../world/worlds';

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
.ph-saga-practice{margin-top:7px;font-size:10px;letter-spacing:.28em;text-align:center;color:#b9b1a0}
.ph-saga-challenge{margin:10px auto 0;width:max-content;max-width:100%;padding:7px 12px;border:1px solid rgba(224,163,92,.38);font-size:11px;font-weight:800;letter-spacing:.22em;text-align:center;color:#e0a35c;background:rgba(20,16,12,.52)}
.ph-saga-challenge.is-missed{color:#cfc4ab;border-color:rgba(232,223,200,.22)}
.ph-saga-fig{display:flex;justify-content:center;gap:14px;margin:16px 0 6px;min-height:64px;align-items:flex-end}
.ph-saga-rule{height:2px;margin:14px auto 16px;width:78%;background:linear-gradient(90deg,transparent,${OCHRE_DK} 16%,${OCHRE} 50%,${OCHRE_DK} 84%,transparent)}
.ph-saga-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 30px}
.ph-saga-row{display:flex;justify-content:space-between;gap:12px;font-size:13px;letter-spacing:.12em;padding:5px 0;border-bottom:1px solid rgba(232,223,200,.07)}
.ph-saga-row span{color:#bdb39c}
.ph-saga-row b{color:#e0a35c;font-weight:700;letter-spacing:.08em;white-space:nowrap}
.ph-saga-line{margin:18px 4px 6px;text-align:center;font-size:14px;font-style:italic;letter-spacing:.06em;line-height:1.6;color:${BONE}}
.ph-saga-line em{color:#e0a35c;font-style:italic}
.ph-saga-line .lbl{display:block;font-style:normal;font-size:9px;letter-spacing:.42em;color:#8d7c60;margin-bottom:6px}
.ph-saga-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(126px,1fr));gap:9px;margin:22px auto 2px}
.ph-saga-btn{display:block;width:100%;padding:11px 14px;background:linear-gradient(180deg,${OCHRE},${OCHRE_DK});border:1px solid rgba(232,223,200,.3);color:#fff4e2;font:inherit;font-size:12px;font-weight:700;letter-spacing:.2em;text-align:center;text-decoration:none;cursor:pointer;transition:filter .15s,transform .1s}
.ph-saga-btn.is-secondary{background:rgba(20,16,12,.62);color:#e0a35c;border-color:rgba(184,116,47,.45)}
.ph-saga-btn:hover{filter:brightness(1.12)}
.ph-saga-btn:active{transform:translateY(1px)}
.ph-saga-status{min-height:15px;margin-top:8px;text-align:center;font-size:10px;letter-spacing:.28em;color:#c79a63}
@media (max-width:560px){.ph-saga-card{padding:24px 22px 22px}.ph-saga-grid{grid-template-columns:1fr}.ph-saga-actions{grid-template-columns:1fr}.ph-saga-btn{font-size:12px}}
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
  const ice = s.iceTraps ?? 0;
  const bolas = s.bolasSnared ?? 0;
  const kylie = s.kylieArcs ?? 0;
  const hares = s.hares ?? 0;
  const bison = s.bison ?? 0;
  const reindeer = s.reindeer ?? 0;
  const stampedes = s.stampedes ?? 0;
  const migrations = s.migrations ?? 0;
  const wolfSteals = s.wolfSteals ?? 0;
  const wolfRouts = s.wolfRouts ?? 0;
  const tribeDowns = s.tribeDowns ?? 0;
  // Priority: the rarest/funniest beat first.
  if (ice > 0) return { lbl: 'THE TRIBE REMEMBERS', html: 'the mammoth driven <em>through the frozen lake</em>' };
  if (migrations > 0) return { lbl: 'THE ELDERS LAUGH', html: 'the reindeer river that <em>cut the hunt in two</em>' };
  if (stampedes > 0) return { lbl: 'THE ELDERS LAUGH', html: 'the red-deer stampede that <em>split the hunt in two</em>' };
  if (wolfRouts > 0) return { lbl: 'THE PACK REMEMBERS', html: `the wolf pack that <em>broke when blood hit snow</em>${wolfRouts > 1 ? ` — ${wolfRouts} times` : ''}` };
  if (tribeDowns > 0) return { lbl: 'THE ELDERS LAUGH', html: `the tribe-mate who got <em>flattened and crawled back up</em>${tribeDowns > 1 ? ` — ${tribeDowns} times` : ''}` };
  if (bolas > 0 && s.mammoths > 0) return { lbl: 'THE TRIBE REMEMBERS', html: 'the bolas snare, the panic, and <em>the spear that followed</em>' };
  if (bolas > 0) return { lbl: 'THE ELDERS LAUGH', html: `<em>${bolas} bolas snare${bolas === 1 ? '' : 's'}</em> turned the chase sideways` };
  if (wolfSteals > 0) return { lbl: 'THE ELDERS LAUGH', html: `the wolves who stole <em>${wolfSteals} piece${wolfSteals === 1 ? '' : 's'} from the feast</em>` };
  if (kylie > 0) return { lbl: 'THE TRIBE REMEMBERS', html: 'the throwing stick that <em>bent around fate</em>' };
  if (reindeer > 0) return { lbl: 'THE TRIBE REMEMBERS', html: `the caribou that <em>fell from the migration river</em>${reindeer > 1 ? ` — ${reindeer} in all` : ''}` };
  if (bison > 0) return { lbl: 'THE TRIBE REMEMBERS', html: `the steppe bison that <em>hit the ground like thunder</em>${bison > 1 ? ` — ${bison} in all` : ''}` };
  if (hares > 0) return { lbl: 'THE ELDERS LAUGH', html: `the snow hare that went <em>poof by the fire</em>${hares > 1 ? ` — ${hares} in all` : ''}` };
  if (tier >= 4) return { lbl: 'THE TRIBE REMEMBERS', html: 'the night the fire <em>roared to the stars</em>' };
  if (s.mammoths >= 2) return { lbl: 'THE TRIBE REMEMBERS', html: `the day <em>${s.mammoths} mammoths</em> fell to the spear` };
  if (best >= 30) return { lbl: 'THE TRIBE REMEMBERS', html: `the throw that flew <em>${best} paces</em> and struck true` };
  if (chase >= 12) return { lbl: 'THE TRIBE REMEMBERS', html: `the <em>long chase at dusk</em> — ${chase} breathless seconds` };
  if (lost >= 4) return { lbl: 'THE ELDERS MUTTER', html: `the hunter who scattered <em>${lost} spears</em> across the steppe` };
  if (s.mammoths >= 1) return { lbl: 'THE TRIBE REMEMBERS', html: 'the first mammoth brought down at the fire-side' };
  if (s.hits >= 1) return { lbl: 'THE TRIBE REMEMBERS', html: 'first blood on the steppe — the hunt had begun' };
  return { lbl: 'THE ELDERS SIGH', html: 'a <em>lean night</em> — the fire burned low, and waited' };
};

const shareStyle = (s: SagaStats): string => {
  if ((s.iceTraps ?? 0) > 0) return 'iceTrap';
  if ((s.migrations ?? 0) > 0) return 'migration';
  if ((s.stampedes ?? 0) > 0) return 'stampede';
  if ((s.wolfRouts ?? 0) > 0) return 'wolfRout';
  if ((s.tribeDowns ?? 0) > 0) return 'tribeDown';
  if ((s.bolasSnared ?? 0) > 0) return 'bolas';
  if ((s.wolfSteals ?? 0) > 0) return 'wolfSteal';
  if ((s.kylieArcs ?? 0) > 0) return 'kylieKill';
  if ((s.bison ?? 0) > 0) return 'bisonDown';
  if ((s.hares ?? 0) > 0) return 'harePoof';
  if (s.mammoths >= 2) return 'multiKill';
  if (s.bestThrowM >= 25) return 'longThrow';
  return '';
};

const PARTY_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const randomPartyCode = (): string =>
  Array.from({ length: 4 }, () => PARTY_CODE_ALPHABET[Math.floor(Math.random() * PARTY_CODE_ALPHABET.length)]).join('');

const shareUrls = (r: RoundResult, practice = false): { recap: URL; challenge: URL; party: URL | null; text: string } => {
  const s = r.saga;
  const date = r.date || new Date().toISOString().slice(0, 10);
  const world = r.world || DEFAULT_WORLD_ID;
  const style = shareStyle(s);
  const params = new URLSearchParams({
    meat: String(Math.round(s.feast)),
    mammoths: String(s.mammoths),
    hares: String(s.hares ?? 0),
    bison: String(s.bison ?? 0),
    reindeer: String(s.reindeer ?? 0),
    deaths: String(s.deaths),
    best: String(Math.round(s.bestThrowM)),
    ice: String(s.iceTraps ?? 0),
    bolas: String(s.bolasSnared ?? 0),
    kylie: String(s.kylieArcs ?? 0),
    stampedes: String(s.stampedes ?? 0),
    migrations: String(s.migrations ?? 0),
    wolves: String(s.wolfSteals ?? 0),
    routs: String(s.wolfRouts ?? 0),
    tribe: String(s.tribeDowns ?? 0),
    date,
    world,
  });
  if (style) params.set('style', style);
  const recap = new URL(`/api/share-daily?${params}`, location.origin);
  const challenge = new URL(`/api/share-challenge?${params}`, location.origin);
  const party = r.mode === 'daily' ? null : new URL('/', location.origin);
  if (party) {
    party.searchParams.set('mode', 'hunt');
    party.searchParams.set('party', randomPartyCode());
    party.searchParams.set('world', world);
  }
  const line = sagaLine(s, r.feastTier.tier).html.replace(/<[^>]+>/g, '');
  const text = [
    `PRIMAL HUNT SAGA - ${r.feastTier.label}`,
    `${Math.round(s.feast)} meat / ${s.mammoths} mammoths / ${s.deaths} deaths`,
    r.challenge ? `${r.challenge.state === 'beat' ? 'Challenge beat' : 'Challenge missed'}: ${Math.round(s.feast)} vs ${r.challenge.target.targetMeat} meat` : '',
    s.bestThrowM > 0 ? `Best throw: ${Math.round(s.bestThrowM)}m` : '',
    line,
    practice ? 'Practice replay - first run counts' : '',
    recap.href,
  ].filter(Boolean).join('\n');
  return { recap, challenge, party, text };
};

const copyText = async (text: string): Promise<void> => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.append(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
};

export type SagaOpts = {
  result: RoundResult;
  practice?: boolean;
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

  private build({ result, practice = false, onPlayAgain }: SagaOpts): HTMLDivElement {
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
    if (practice) card.append(el('div', 'ph-saga-practice', 'PRACTICE RUN — FIRST RUN COUNTS'));
    if (r.challenge) {
      const target = r.challenge.target.targetMeat;
      const delta = Math.abs(r.challenge.delta);
      const txt = r.challenge.state === 'beat'
        ? `CHALLENGE BEAT +${delta} · TARGET ${target} MEAT`
        : `MISSED BY ${delta} · TARGET ${target} MEAT`;
      card.append(el('div', `ph-saga-challenge is-${r.challenge.state}`, txt));
    }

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
      ['HARE POOFS', String(s.hares ?? 0)],
      ['BISON TAKEN', String(s.bison ?? 0)],
      ['REINDEER TAKEN', String(s.reindeer ?? 0)],
      ['WOLVES TAKEN', String(s.wolves)],
      ['DEATHS', String(s.deaths)],
      ['BEST THROW', s.bestThrowM > 0 ? `${Math.round(s.bestThrowM)} M` : '—'],
      ['ICE DRIVES', String(s.iceTraps ?? 0)],
      ['STAMPEDE', String(s.stampedes ?? 0)],
      ['MIGRATION', String(s.migrations ?? 0)],
      ['BOLAS SNARES', String(s.bolasSnared ?? 0)],
      ['KYLIE ARCS', String(s.kylieArcs ?? 0)],
      ['WOLF THEFTS', String(s.wolfSteals ?? 0)],
      ['PACK ROUTS', String(s.wolfRouts ?? 0)],
      ['TRIBE DOWNS', String(s.tribeDowns ?? 0)],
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

    const share = shareUrls(r, practice);
    const actions = el('div', 'ph-saga-actions');
    const copy = el('button', 'ph-saga-btn is-secondary', 'COPY SAGA');
    const challenge = el('a', 'ph-saga-btn is-secondary', 'CHALLENGE');
    challenge.href = share.challenge.href;
    challenge.target = '_blank';
    challenge.rel = 'noopener';
    const party = share.party ? el('a', 'ph-saga-btn is-secondary', 'PARTY HUNT') : null;
    if (party && share.party) {
      party.href = share.party.href;
      party.target = '_blank';
      party.rel = 'noopener';
    }
    const btn = el('button', 'ph-saga-btn', 'PLAY AGAIN');
    const status = el('div', 'ph-saga-status');
    copy.onclick = async () => {
      try {
        if (navigator.share) await navigator.share({ title: 'Primal Hunt Saga', text: share.text, url: share.recap.href });
        else await copyText(share.text);
        status.textContent = 'SAGA COPIED';
      } catch {
        await copyText(share.text);
        status.textContent = 'SAGA COPIED';
      }
    };
    btn.onclick = onPlayAgain;
    if (party) actions.append(copy, challenge, party, btn);
    else actions.append(copy, challenge, btn);
    card.append(actions, status);
    return card;
  }

  dispose(): void { this.root.remove(); }
}
