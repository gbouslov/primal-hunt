// Evolution-mode HUD — right-side species-ladder scoreboard, evolve/devolve
// banners, win screen. Stone & bone palette matching hud.ts; self-injects its
// own <style>. Pointer-events none except the win overlay.

import type { EvoPhase, Standing } from '../game/evolution';
import { RUNG_COUNT, SPECIES_LADDER, type Rung } from '../game/species-ladder';
import { DEFAULT_WORLD_ID, sanitizeWorldId } from '../world/worlds';

const SLOT_H = 60; // px per ladder rung (5 rungs → bigger, readable slots)
const CHIP = 28; // chip diameter
const PIPS = 2; // kill pips per rung (KILLS_PER_RUNG) — matches species-ladder

const CSS = `
.ph-evo{position:fixed;inset:0;z-index:901;pointer-events:none;font-family:'Avenir Next Condensed','Arial Narrow','Helvetica Neue',sans-serif;letter-spacing:.04em;color:#ddd3c0;user-select:none}
.ph-evo-ladder{position:absolute;right:18px;top:50%;transform:translateY(-50%);width:208px;background:rgba(10,12,15,.72);border:1px solid rgba(221,211,192,.18);box-shadow:0 8px 30px rgba(0,0,0,.55)}
.ph-evo-head{padding:8px 12px;font-size:11px;letter-spacing:.34em;color:#8d9aa6;border-bottom:1px solid rgba(221,211,192,.14)}
.ph-evo-rows{position:relative}
.ph-evo-rung{display:flex;align-items:center;gap:9px;height:${SLOT_H}px;padding:0 12px;border-bottom:1px solid rgba(221,211,192,.07)}
.ph-evo-rung:last-child{border-bottom:none}
.ph-evo-num{width:18px;font-size:15px;font-weight:700;color:#8d9aa6;text-align:right;flex:none}
.ph-evo-rung.is-top .ph-evo-num{color:#e0a35c}
.ph-evo-spwrap{flex:1;min-width:0}
.ph-evo-sp{font-size:12px;letter-spacing:.1em;color:#d3c9b2;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:700}
.ph-evo-rung.is-top .ph-evo-sp{color:#ece4d2}
.ph-evo-bl{font-size:9px;letter-spacing:.04em;color:#8d9aa6;text-transform:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.ph-evo-chips{position:absolute;top:0;right:100%;width:170px;height:100%;margin-right:10px}
.ph-evo-chip{position:absolute;width:${CHIP}px;height:${CHIP + 8}px;transition:top .3s ease-out,right .3s ease-out,opacity .3s}
.ph-evo-chip-d{width:${CHIP}px;height:${CHIP}px;display:grid;place-items:center;border-radius:50%;background:rgba(15,18,22,.92);border:1px solid rgba(221,211,192,.35);font-size:10px;font-weight:700;letter-spacing:.05em;color:#ddd3c0;text-shadow:0 1px 2px #000}
.ph-evo-chip.is-you .ph-evo-chip-d{background:linear-gradient(180deg,#b8742f,#8f5520);border-color:#e0a35c;color:#1a1208;text-shadow:none}
.ph-evo-chip.is-you{z-index:2}
.ph-evo-chip.is-dead{opacity:.4}
.ph-evo-pips{display:flex;justify-content:center;gap:3px;margin-top:2px;height:5px}
.ph-evo-pip{width:5px;height:5px;border-radius:50%;background:rgba(221,211,192,.22);box-shadow:inset 0 0 0 1px rgba(0,0,0,.4)}
.ph-evo-pip.on{background:#e0a35c;box-shadow:0 0 4px rgba(224,163,92,.7)}
.ph-evo-banner{position:absolute;top:24%;left:50%;transform:translateX(-50%);text-align:center;opacity:0;transition:opacity .3s}
.ph-evo-banner.is-in{opacity:1}
.ph-evo-kicker{font-size:12px;letter-spacing:.42em;color:#e0a35c;margin-bottom:6px}
.ph-evo-banner.is-down .ph-evo-kicker{color:#d9774f;animation:phEvoFlash .5s 3}
.ph-evo-title{margin:0;font-size:clamp(26px,4.5vw,40px);line-height:1;font-weight:700;letter-spacing:.08em;color:#ece4d2;text-shadow:0 2px 0 #1a1410,0 6px 18px rgba(0,0,0,.8)}
.ph-evo-banner.is-down .ph-evo-title{color:#d9774f}
.ph-evo-flavor{margin-top:8px;font-size:13px;letter-spacing:.18em;color:#9aa3ab}
@keyframes phEvoFlash{50%{opacity:.35}}
.ph-evo-clip{position:absolute;left:22px;top:136px;width:min(338px,calc(100vw - 44px));padding:10px 13px 11px;background:linear-gradient(160deg,rgba(30,24,17,.88),rgba(10,12,15,.76));border:1px solid rgba(224,163,92,.34);border-left:3px solid #e0a35c;box-shadow:0 14px 38px rgba(0,0,0,.42),inset 0 0 24px rgba(184,116,47,.08);opacity:0;transform:translateX(-8px);transition:opacity .22s,transform .22s;pointer-events:none}
.ph-evo-clip.is-on{opacity:1;transform:translateX(0)}
.ph-evo-clip-k{font-size:9px;letter-spacing:.42em;color:#8d9aa6}
.ph-evo-clip-t{margin-top:3px;font-size:16px;font-weight:800;letter-spacing:.18em;color:#f4e4be;text-shadow:0 2px 8px rgba(0,0,0,.82)}
.ph-evo-clip-b{margin-top:3px;font-size:11px;letter-spacing:.14em;line-height:1.35;color:#e0a35c}
.ph-evo-count{position:absolute;top:14%;left:50%;transform:translateX(-50%);text-align:center;font-size:15px;letter-spacing:.3em;color:#ece4d2;text-shadow:0 2px 8px rgba(0,0,0,.85)}
.ph-evo-count b{display:block;font-size:34px;letter-spacing:.1em;color:#e0a35c}
.ph-evo-end{position:absolute;inset:0;display:grid;place-items:center;background:rgba(5,7,9,.78);pointer-events:auto}
.ph-evo-panel{width:min(560px,calc(100vw - 48px));padding:34px 40px 28px;text-align:center;background:linear-gradient(165deg,rgba(34,39,46,.95),rgba(20,23,28,.96));border:1px solid rgba(221,211,192,.18);outline:1px solid rgba(0,0,0,.6);outline-offset:4px;box-shadow:0 30px 80px rgba(0,0,0,.7)}
.ph-evo-rule{height:2px;margin:16px auto;width:72%;background:linear-gradient(90deg,transparent,#b8742f 18%,#e0a35c 50%,#b8742f 82%,transparent)}
.ph-evo-walk{position:relative;height:84px;margin:4px auto 10px;overflow:hidden;border-bottom:1px solid rgba(224,163,92,.35)}
.ph-evo-walker{position:absolute;bottom:2px;left:0;width:64px;height:72px;animation:phEvoWalk 5s linear infinite}
.ph-evo-walker svg{width:100%;height:100%;animation:phEvoBob .5s ease-in-out infinite alternate}
@keyframes phEvoWalk{from{transform:translateX(-70px)}to{transform:translateX(calc(100% + 540px))}}
@keyframes phEvoBob{from{transform:translateY(0)}to{transform:translateY(-3px)}}
.ph-evo-row{display:flex;justify-content:space-between;gap:10px;max-width:420px;margin:4px auto;font-size:13px;letter-spacing:.14em}
.ph-evo-row .n{color:#c9bfa9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ph-evo-row.is-you .n{color:#e0a35c;font-weight:700}
.ph-evo-row .s{color:#8d9aa6;font-size:11px;text-transform:uppercase}
.ph-evo-row b{color:#ece4d2;font-weight:700}
.ph-evo-list{max-height:200px;overflow-y:auto;margin-top:6px}
.ph-evo-awards{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:460px;margin:8px auto 12px}
.ph-evo-award{padding:8px 7px;background:rgba(9,11,14,.45);border:1px solid rgba(221,211,192,.12)}
.ph-evo-award span{display:block;font-size:9px;letter-spacing:.2em;color:#8d9aa6}
.ph-evo-award b{display:block;margin-top:5px;font-size:12px;letter-spacing:.1em;color:#e0a35c;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ph-evo-btn{margin-top:22px;padding:13px 26px;background:linear-gradient(180deg,#b8742f,#8f5520);border:1px solid #e0a35c;color:#1a1208;font:inherit;font-size:15px;font-weight:600;letter-spacing:.22em;cursor:pointer}
.ph-evo-btn:hover{background:linear-gradient(180deg,#d18a3e,#a06226)}
.ph-evo-actions{display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:22px}
.ph-evo-actions .ph-evo-btn{margin-top:0;text-decoration:none;display:inline-block}
.ph-evo-btn.is-secondary{background:rgba(15,18,22,.72);color:#ece4d2}
.ph-evo-btn.is-secondary:hover{background:rgba(45,38,31,.9);color:#fff4e2}
.ph-evo-status{min-height:18px;margin-top:10px;font-size:11px;letter-spacing:.2em;color:#9aa3ab}
@media (max-width:560px){.ph-evo-awards{grid-template-columns:1fr}.ph-evo-award{padding:7px}.ph-evo-award b{font-size:11px}}
`;

const SILHOUETTE = '<svg viewBox="0 0 64 72" fill="none" stroke="#ece4d2" stroke-width="5" '
  + 'stroke-linecap="round" stroke-linejoin="round"><circle cx="32" cy="9" r="6" fill="#ece4d2" '
  + 'stroke="none"/><path d="M32 16 L32 38 M32 22 L20 32 M32 22 L44 28 L50 19 M32 38 L20 54 L15 68 '
  + 'M32 38 L42 52 L46 68"/></svg>';

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string, text?: string,
): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const initials = (name: string): string => {
  const parts = name.trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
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

const PARTY_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const randomPartyCode = (): string =>
  Array.from({ length: 4 }, () => PARTY_CODE_ALPHABET[Math.floor(Math.random() * PARTY_CODE_ALPHABET.length)]).join('');

type EvoAwards = {
  top: Standing | undefined;
  rival: Standing | undefined;
};

type EvoBeat = {
  key: string;
  label: string;
  line: string;
};

const awardsFor = (champ: Standing | undefined, standings: Standing[]): EvoAwards => ({
  top: [...standings].sort((a, b) => b.kills - a.kills || b.rung - a.rung || a.name.localeCompare(b.name))[0],
  rival: standings.find((s) => s.id !== champ?.id),
});

const beatFor = (champ: Standing | undefined, awards: EvoAwards): EvoBeat => {
  if ((champ?.deaths ?? 0) === 0) {
    return { key: 'clean', label: 'NO-DEATH ASCENT', line: 'No clubs. No respawn. Just the climb.' };
  }
  if ((champ?.kills ?? 0) >= 10) {
    return { key: 'blood', label: 'BLOOD KING', line: 'Ten bodies fed the ladder.' };
  }
  if ((awards.rival?.rung ?? 0) >= RUNG_COUNT - 1) {
    return { key: 'duel', label: 'FINAL-FORM DUEL', line: 'The last rung had witnesses.' };
  }
  if ((champ?.deaths ?? 0) >= 3) {
    return { key: 'comeback', label: 'COMEBACK CLIMB', line: 'Clubbed back. Climbed anyway.' };
  }
  return { key: 'survivor', label: 'LAST ONE STANDING', line: 'The ladder chose a survivor.' };
};

export class EvoHUD {
  private readonly root = el('div', 'ph-evo');
  private readonly chipsHost: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly bKicker: HTMLDivElement;
  private readonly bTitle: HTMLHeadingElement;
  private readonly bFlavor: HTMLDivElement;
  private readonly clip: HTMLDivElement;
  private readonly clipTitle: HTMLDivElement;
  private readonly clipBody: HTMLDivElement;
  private readonly count: HTMLDivElement;
  private readonly chips = new Map<string, HTMLDivElement>();
  private localId = '';
  private bannerTimer = 0;

  constructor() {
    if (!document.getElementById('ph-evo-style')) {
      const s = el('style');
      s.id = 'ph-evo-style';
      s.textContent = CSS;
      document.head.append(s);
    }
    const ladder = el('div', 'ph-evo-ladder');
    ladder.append(el('div', 'ph-evo-head', 'THE LADDER'));
    const rows = el('div', 'ph-evo-rows');
    for (let rung = RUNG_COUNT; rung >= 1; rung--) {
      const d = SPECIES_LADDER[rung - 1];
      const row = el('div', `ph-evo-rung${rung === RUNG_COUNT ? ' is-top' : ''}`);
      row.title = `${d.species} — ${d.blurb}`;
      const wrap = el('div', 'ph-evo-spwrap');
      wrap.append(el('div', 'ph-evo-sp', d.species), el('div', 'ph-evo-bl', d.blurb));
      row.append(el('div', 'ph-evo-num', String(rung)), wrap);
      rows.append(row);
    }
    this.chipsHost = el('div', 'ph-evo-chips');
    rows.append(this.chipsHost);
    ladder.append(rows);

    this.banner = el('div', 'ph-evo-banner');
    this.bKicker = el('div', 'ph-evo-kicker');
    this.bTitle = el('h1', 'ph-evo-title');
    this.bFlavor = el('div', 'ph-evo-flavor');
    this.banner.append(this.bKicker, this.bTitle, this.bFlavor);

    this.clip = el('div', 'ph-evo-clip');
    this.clip.append(el('div', 'ph-evo-clip-k', 'CLIP MOMENT'));
    this.clipTitle = el('div', 'ph-evo-clip-t');
    this.clipBody = el('div', 'ph-evo-clip-b');
    this.clip.append(this.clipTitle, this.clipBody);

    this.count = el('div', 'ph-evo-count');
    this.count.style.display = 'none';

    this.root.append(ladder, this.banner, this.clip, this.count);
    document.body.append(this.root);
  }

  setLocalId(id: string): void { this.localId = id; }

  /** Reconcile chips to standings; climbs/demotions animate via top transition.
   *  Each chip shows the player's initials plus kill pips (0/2) banked toward
   *  the next rung — top-rung chips show all pips filled (one kill from a win). */
  setStandings(standings: Standing[]): void {
    const seen = new Set<string>();
    const perRung = new Map<number, number>();
    for (const st of standings) {
      seen.add(st.id);
      let chip = this.chips.get(st.id);
      if (!chip) {
        chip = el('div', 'ph-evo-chip');
        chip.title = st.name;
        chip.append(el('div', 'ph-evo-chip-d', initials(st.name)));
        const pips = el('div', 'ph-evo-pips');
        for (let i = 0; i < PIPS; i++) pips.append(el('div', 'ph-evo-pip'));
        chip.append(pips);
        this.chips.set(st.id, chip);
        this.chipsHost.append(chip);
      }
      chip.classList.toggle('is-you', st.id === this.localId);
      chip.classList.toggle('is-dead', !st.alive);
      const banked = st.rung === RUNG_COUNT ? PIPS : (st.rungKills ?? 0);
      const pipEls = chip.querySelectorAll('.ph-evo-pip');
      pipEls.forEach((p, i) => p.classList.toggle('on', i < banked));
      const idx = perRung.get(st.rung) ?? 0;
      perRung.set(st.rung, idx + 1);
      chip.style.top = `${(RUNG_COUNT - st.rung) * SLOT_H + (SLOT_H - CHIP - 8) / 2}px`;
      chip.style.right = `${idx * (CHIP + 5)}px`;
    }
    for (const [id, chip] of this.chips) {
      if (!seen.has(id)) { chip.remove(); this.chips.delete(id); }
    }
  }

  showEvolve(rung: Rung): void {
    const d = SPECIES_LADDER[rung - 1];
    this.showBanner('EVOLVED', `→ ${d.species.toUpperCase()}`, d.flavor, false);
    this.showClip('EVOLVED', `${d.species.toUpperCase()} unlocked. The climb is visible now.`);
  }

  showDemote(rung: Rung): void {
    const d = SPECIES_LADDER[rung - 1];
    this.showBanner('DEVOLVED', `→ ${d.species.toUpperCase()}`,
      'The ladder is slick with blood. Climb again.', true);
    this.showClip('BONKED BACK', `Dropped to ${d.species.toUpperCase()}. The comeback starts here.`);
  }

  showKillProgress(kills: number, needed = PIPS): void {
    this.showBanner('RUNG KILL', `${Math.min(kills, needed)}/${needed}`,
      kills + 1 >= needed ? 'One more body climbs the ladder.' : 'Blood remembers. Keep climbing.', false);
    this.showClip('RUNG KILL', `${Math.min(kills, needed)}/${needed} toward evolution. One more turns the body.`);
  }

  showRevenge(name: string): void {
    this.showBanner('REVENGE', name.toUpperCase(), 'The ladder remembers.', false);
    this.showClip('REVENGE', `${name.toUpperCase()} got sent back. The rivalry is now the story.`);
  }

  showMoment(kicker: string, title: string, flavor: string): void {
    this.showBanner(kicker, title.toUpperCase(), flavor, false);
    this.showClip(kicker, `${title.toUpperCase()} — ${flavor}`);
  }

  private showBanner(kicker: string, title: string, flavor: string, down: boolean): void {
    this.bKicker.textContent = kicker;
    this.bTitle.textContent = title;
    this.bFlavor.textContent = flavor;
    this.banner.classList.toggle('is-down', down);
    this.banner.classList.add('is-in');
    window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => this.banner.classList.remove('is-in'), 2800);
  }

  private clipTimer = 0;
  private showClip(title: string, body: string, ms = 5600): void {
    this.clipTitle.textContent = title;
    this.clipBody.textContent = body;
    this.clip.classList.add('is-on');
    window.clearTimeout(this.clipTimer);
    this.clipTimer = window.setTimeout(() => this.clip.classList.remove('is-on'), ms);
  }

  /** Warmup countdown / hidden while live. END is covered by showWin. */
  setPhase(phase: EvoPhase, secondsLeft: number): void {
    if (phase === 'warmup') {
      this.count.style.display = '';
      this.count.innerHTML = '';
      this.count.append(el('span', undefined, 'EVOLUTION BEGINS IN'));
      this.count.append(el('b', undefined, String(Math.max(1, Math.ceil(secondsLeft)))));
    } else {
      this.count.style.display = 'none';
    }
  }

  /** Win screen: winner + silhouette walk-off + standings + restart CTA. */
  showWin(winnerId: string, standings: Standing[], onRestart: () => void): void {
    const winner = standings.find((s) => s.id === winnerId);
    const mine = standings.find((s) => s.id === this.localId);
    const share = this.shareUrls(winner, mine, standings);
    const o = el('div', 'ph-evo-end');
    const p = el('div', 'ph-evo-panel');
    p.append(el('div', 'ph-evo-kicker', 'FOUR MILLION YEARS, FIVE FORMS, ONE SURVIVOR'));
    p.append(el('h1', 'ph-evo-title',
      `${(winner?.name ?? 'UNKNOWN').toUpperCase()} STANDS ALONE`));
    p.append(el('div', 'ph-evo-flavor', 'FROM THE TALL GRASS TO THE DRAWN BOW — THE LADDER IS CLIMBED'));
    const walk = el('div', 'ph-evo-walk');
    const walker = el('div', 'ph-evo-walker');
    walker.innerHTML = SILHOUETTE;
    walk.append(walker);
    p.append(el('div', 'ph-evo-rule'), walk);
    const awards = awardsFor(winner, standings);
    const beat = beatFor(winner, awards);
    const awardGrid = el('div', 'ph-evo-awards');
    const awardRows: Array<[string, string]> = [
      ['APEX PREDATOR', `${awards.top?.name ?? 'UNKNOWN'} · ${awards.top?.kills ?? 0} KILLS`],
      ['CLOSEST RIVAL', awards.rival ? `${awards.rival.name} · RUNG ${awards.rival.rung} · ${awards.rival.kills} KILLS` : 'NONE'],
      ['MATCH BEAT', beat.label],
    ];
    for (const [label, value] of awardRows) {
      const a = el('div', 'ph-evo-award');
      a.append(el('span', undefined, label), el('b', undefined, value.toUpperCase()));
      awardGrid.append(a);
    }
    p.append(awardGrid);
    const list = el('div', 'ph-evo-list');
    standings.forEach((s, i) => {
      const row = el('div', `ph-evo-row${s.id === this.localId ? ' is-you' : ''}`);
      row.append(el('span', 'n', `${i + 1}. ${s.name}${s.id === this.localId ? ' (YOU)' : ''}`));
      row.append(el('span', 's', SPECIES_LADDER[s.rung - 1].species));
      row.append(el('b', undefined, `${s.kills} KILLS`));
      list.append(row);
    });
    p.append(list);
    const actions = el('div', 'ph-evo-actions');
    const copy = el('button', 'ph-evo-btn is-secondary', 'COPY EVOLUTION');
    const challenge = el('a', 'ph-evo-btn is-secondary', 'CHALLENGE');
    challenge.href = share.challenge.href;
    challenge.target = '_blank';
    challenge.rel = 'noopener';
    const party = el('a', 'ph-evo-btn is-secondary', 'PARTY DUEL');
    party.href = share.party.href;
    party.target = '_blank';
    party.rel = 'noopener';
    const btn = el('button', 'ph-evo-btn', 'EVOLVE AGAIN');
    const status = el('div', 'ph-evo-status');
    copy.onclick = async () => {
      try {
        if (navigator.share) await navigator.share({ title: 'Primal Hunt Evolution', text: share.text, url: share.challenge.href });
        else await copyText(share.text);
        status.textContent = 'EVOLUTION COPIED';
      } catch {
        await copyText(share.text);
        status.textContent = 'EVOLUTION COPIED';
      }
    };
    btn.onclick = onRestart;
    actions.append(copy, challenge, party, btn);
    p.append(actions, status);
    o.append(p);
    this.root.append(o);
  }

  private shareUrls(
    winner: Standing | undefined, mine: Standing | undefined, standings: Standing[],
  ): { challenge: URL; party: URL; text: string } {
    const champ = winner ?? standings[0];
    const me = mine ?? champ;
    const awards = awardsFor(champ, standings);
    const beat = beatFor(champ, awards);
    const date = new Date().toISOString().slice(0, 10);
    const world = sanitizeWorldId((window as any).__ph?.world?.id, DEFAULT_WORLD_ID);
    const params = new URLSearchParams({
      winner: champ?.name ?? 'Unknown',
      kills: String(champ?.kills ?? 0),
      deaths: String(champ?.deaths ?? 0),
      rung: String(champ?.rung ?? 1),
      me: me?.name ?? '',
      myKills: String(me?.kills ?? 0),
      myRung: String(me?.rung ?? 1),
      players: String(standings.length),
      top: awards.top?.name ?? '',
      topKills: String(awards.top?.kills ?? 0),
      rival: awards.rival?.name ?? '',
      rivalRung: String(awards.rival?.rung ?? 0),
      rivalKills: String(awards.rival?.kills ?? 0),
      beat: beat.key,
      date,
      world,
    });
    const challenge = new URL(`/api/share-evolution?${params}`, location.origin);
    const party = new URL('/', location.origin);
    party.searchParams.set('mode', 'evolution');
    party.searchParams.set('party', randomPartyCode());
    party.searchParams.set('challenge', params.toString());
    const text = [
      'PRIMAL HUNT EVOLUTION',
      `${champ?.name ?? 'Unknown'} stood alone: ${champ?.kills ?? 0} kills / rung ${champ?.rung ?? 1}`,
      me && me.id !== champ?.id ? `My climb: ${me.kills} kills / rung ${me.rung}` : '',
      awards.top ? `Apex predator: ${awards.top.name} (${awards.top.kills} kills)` : '',
      awards.rival ? `Closest rival: ${awards.rival.name} at rung ${awards.rival.rung}` : '',
      `Match beat: ${beat.label} - ${beat.line}`,
      'Climb from ape to archer. Get clubbed, go back to ape.',
      challenge.href,
    ].filter(Boolean).join('\n');
    return { challenge, party, text };
  }

  dispose(): void {
    window.clearTimeout(this.bannerTimer);
    window.clearTimeout(this.clipTimer);
    this.root.remove();
  }
}
