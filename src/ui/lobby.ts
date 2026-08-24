// Lobby v2 — cinematic title/party screens with live 3D character preview,
// full appearance customization (gender/skin/hair/warpaint/weapon), party
// lineup on the dais, and appearance broadcast over the wire.
// Self-contained overlay: appends itself to <body>, removes itself on start.

import './lobby.css';
import { NetRoom, selfId } from '../net/room';
import { previewTeams } from '../net/protocol';
import type {
  CavemanAppearance, GameMode, LobbyMember, LobbyMsg, PlayerProfile, Species, WeaponKind,
} from '../net/protocol';
import { CharPreview, HAIR_DEFS, SKIN_RAMPS, WARPAINTS } from './char-preview';
import type { PreviewMember } from './char-preview';
import { GameAudio } from '../core/audio';
import { SPECIES_LADDER } from '../game/species-ladder';
import { huntPerk } from '../player/species-profile';
import { loadDailyRecord, todayUTC, type DailyRecord } from '../game/daily-state';
import {
  parseDailyChallenge, parseEvolutionChallenge,
  type DailyChallengeTarget, type EvolutionChallengeTarget,
} from '../game/challenge';
import type { WeaponKind as HuntWeapon } from '../player/weapons';
import { dailySeed } from '../core/rng';
import {
  DEFAULT_WORLD_ID, WORLD_IDS, WORLD_PRESETS, sanitizeWorldId, worldForDailySeed, type WorldId,
} from '../world/worlds';

/** Starting weapons offered as lobby cards (the iconic five). The rest of the hunt
 *  arsenal is reachable in-game on number keys / mousewheel — not crammed into the row. */
export type StartWeapon = 'spear' | 'atlatl' | 'sling' | 'club' | 'bow';
/** Map a lobby starting choice onto the wire `loadout` (spear/atlatl/sling only).
 *  club/bow have no wire value — peers see the closest stand-in; main.ts reads
 *  Session.startWeapon for the true equip via weapons.configure({ current }). */
const WIRE_LOADOUT: Record<StartWeapon, WeaponKind> = {
  spear: 'spear', atlatl: 'atlatl', sling: 'sling', club: 'spear', bow: 'spear',
};

export type Session = {
  net: NetRoom | null;
  self: PlayerProfile & { appearance: CavemanAppearance; loadout: WeaponKind };
  /** True hunt starting weapon (full arsenal). main.ts: weapons.configure({ current: startWeapon }). */
  startWeapon: HuntWeapon;
  world: WorldId;
  mode: GameMode;
  challenge?: DailyChallengeTarget | null;
  evoChallenge?: EvolutionChallengeTarget | null;
};

const MODES: Record<GameMode, { title: string; tag: string; blurb: string }> = {
  evolution: {
    title: 'EVOLUTION', tag: 'HEADLINER · BOTS FILL TO 12',
    blurb: 'Climb from ape to archer. Get clubbed, go back to ape.',
  },
  daily: {
    title: 'DAILY HUNT', tag: 'SOLO · ONE RUN COUNTS',
    blurb: 'Same steppe for everyone today. Ten minutes to post the biggest saga.',
  },
  hunt: {
    title: 'THE HUNT', tag: 'CO-OP · DRIVE THE HERD',
    blurb: 'You are the steppe\'s hunter. Push mammoths onto cracking ice, butcher the kill, feed the fire.',
  },
};

// Five playable hominins in THE HUNT — title/trait/blurb pulled straight from the
// species ladder so the lobby fiction matches Evolution mode exactly. Short
// display titles keep the 5-card row compact; ladder.species is the full latin.
const SPECIES_TITLE: Record<Species, string> = {
  afarensis: 'AFARENSIS', erectus: 'ERECTUS', heidelbergensis: 'HEIDELBERG.',
  neanderthal: 'NEANDERTHAL', sapiens: 'SAPIENS',
};
const SPECIES: Record<Species, { title: string; tag: string; blurb: string }> =
  Object.fromEntries(SPECIES_LADDER.map((r) => [r.id, {
    title: SPECIES_TITLE[r.id], tag: r.trait, blurb: r.blurb,
  }])) as Record<Species, { title: string; tag: string; blurb: string }>;
/** Hunt species pick order = ladder order (afarensis → sapiens). */
const SPECIES_ORDER: readonly Species[] = SPECIES_LADDER.map((r) => r.id);

const WEAPONS: Record<StartWeapon, { title: string; tag: string; svg: string }> = {
  spear: {
    title: 'SPEAR', tag: 'HEAVY · TRUE',
    svg: '<line x1="9" y1="40" x2="33" y2="16"/><path d="M30 10 L41 7 L38 18 Z"/>',
  },
  atlatl: {
    // Lever device: hooked throwing board (lower-left) launching a thin dart.
    title: 'ATLATL', tag: 'LEVER · FAST',
    svg: '<path d="M8 42 L26 24 q4 -4 2 -9"/><path d="M26 17 q4 -1 4 4"/><line x1="13" y1="34" x2="43" y2="5"/><path d="M37 8 l5 -1 -1 5"/><path d="M40 4 l3 2 M41 7 l2 1"/>',
  },
  sling: {
    title: 'SLING', tag: 'SWIFT · ENDLESS',
    svg: '<path d="M15 6 q-3 15 7 21 q10 -6 7 -21"/><ellipse cx="22" cy="29" rx="6" ry="3.6"/><path d="M22 33 q3 7 9 9"/>',
  },
  club: {
    // Burl-headed cudgel: knotted heavy head, tapered grip.
    title: 'CLUB', tag: 'CLOSE · BRUTAL',
    svg: '<path d="M11 41 L26 26"/><path d="M26 26 q-6 -8 1 -14 q9 -7 14 1 q5 8 -3 13 q-7 4 -12 0 Z"/><path d="M9 43 l4 -4"/>',
  },
  bow: {
    // Drawn longbow: stave arc + string + nocked arrow.
    title: 'BOW', tag: 'DRAWN · DEADLY',
    svg: '<path d="M14 6 q14 18 0 36"/><line x1="14" y1="6" x2="14" y2="42"/><line x1="14" y1="24" x2="40" y2="24"/><path d="M40 24 l-6 -3 m6 3 l-6 3"/>',
  },
};

const GENDERS: readonly ['male' | 'female', string, string][] = [
  ['male', 'HUNTER', '<circle cx="24" cy="11" r="6"/><path d="M7 40 q3 -15 17 -15 q14 0 17 15"/>'],
  ['female', 'HUNTRESS', '<circle cx="24" cy="11" r="6"/><path d="M12 40 q3 -15 12 -15 q9 0 12 15"/>'],
];

const LOOK_KEY = 'ph-look-v1';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I/L/O — unambiguous on screen
const randomCode = (): string =>
  Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('');
const cleanPartyCode = (raw: string | null): string =>
  (raw ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string, text?: string,
): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const icon = (inner: string, cls = 'ph-wicon'): HTMLElement => {
  const s = el('span', cls);
  s.innerHTML = `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  return s;
};

/** Subtle pointer parallax tilt on a card. */
const parallax = (card: HTMLElement): void => {
  card.addEventListener('pointermove', (e) => {
    const r = card.getBoundingClientRect();
    const dx = (e.clientX - r.left) / r.width - 0.5, dy = (e.clientY - r.top) / r.height - 0.5;
    card.style.transform = `perspective(640px) rotateY(${(dx * 4).toFixed(2)}deg) rotateX(${(-dy * 4).toFixed(2)}deg) translateY(-2px)`;
  });
  card.addEventListener('pointerleave', () => { card.style.transform = ''; });
};

const click = (): void => GameAudio.get().play('uiClick');

const dailyShareStyle = (s: DailyRecord['saga']): string => {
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

const dailyShareParams = (rec: DailyRecord): URLSearchParams => {
  const s = rec.saga;
  const params = new URLSearchParams({
    meat: String(Math.round(s.feast ?? rec.score)),
    mammoths: String(s.mammoths ?? 0),
    hares: String(s.hares ?? 0),
    bison: String(s.bison ?? 0),
    reindeer: String(s.reindeer ?? 0),
    world: rec.world ?? DEFAULT_WORLD_ID,
    deaths: String(s.deaths ?? 0),
    best: String(Math.round(s.bestThrowM ?? 0)),
    ice: String(s.iceTraps ?? 0),
    bolas: String(s.bolasSnared ?? 0),
    kylie: String(s.kylieArcs ?? 0),
    stampedes: String(s.stampedes ?? 0),
    migrations: String(s.migrations ?? 0),
    wolves: String(s.wolfSteals ?? 0),
    routs: String(s.wolfRouts ?? 0),
    tribe: String(s.tribeDowns ?? 0),
    date: rec.date,
  });
  const style = dailyShareStyle(s);
  if (style) params.set('style', style);
  return params;
};

export class Lobby {
  private readonly root = el('div', 'ph-lobby');
  private readonly main = el('div', 'ph-main');
  private readonly pvHost = el('div', 'ph-pv');
  private readonly pvCap = el('div', 'ph-pv-cap');
  private readonly preview: CharPreview;
  private species: Species = 'sapiens';
  private gender: 'male' | 'female' = 'male';
  private skinTone = 2;
  private hairIdx = 1;
  private paintIdx = 0;
  private startWeapon: StartWeapon = 'spear'; // lobby pick → in-game starting equip
  private worldId: WorldId = DEFAULT_WORLD_ID;
  private gameMode: GameMode = 'evolution';
  private dailyChallenge: DailyChallengeTarget | null = null;
  private evoChallenge: EvolutionChallengeTarget | null = null;
  private inviteCode: string | null = null;
  private hunterName = '';
  private net: NetRoom | null = null;
  private readonly members = new Map<string, LobbyMember>();
  private ready = false;
  private started = false;
  private roster: HTMLDivElement | null = null;
  private partyFoot: HTMLDivElement | null = null;

  constructor(private readonly onStart: (session: Session) => void) {
    this.loadLook();
    const bg = el('div', 'ph-bg');
    bg.append(el('div', 'ph-aurora ph-aurora-a'), el('div', 'ph-aurora ph-aurora-b'));
    const side = el('div', 'ph-side');
    side.append(this.pvHost, this.pvCap);
    const stage = el('div', 'ph-stage');
    stage.append(this.main, side);
    this.root.append(bg, stage);
    document.body.append(this.root);
    this.preview = new CharPreview(this.pvHost);
    GameAudio.get().attachGestureInit();
    this.renderTitle();
    this.syncPreview();
    if (this.inviteCode) queueMicrotask(() => this.enterParty(this.inviteCode!));
  }

  // ---- look state ----

  private appearance(): CavemanAppearance {
    return {
      species: this.species, gender: this.gender, skinTone: this.skinTone,
      hairColor: HAIR_DEFS[this.hairIdx].id, warpaint: WARPAINTS[this.paintIdx].id,
    };
  }

  private profile(): Session['self'] {
    return {
      id: selfId, name: this.hunterName.trim().slice(0, 14) || 'Nameless',
      species: this.species, appearance: this.appearance(),
      loadout: WIRE_LOADOUT[this.startWeapon], // wire-safe stand-in for club/bow
    };
  }

  private selfMember(): LobbyMember { return { ...this.profile(), ready: this.ready }; }

  private dailyWorld(): WorldId {
    const date = this.dailyChallenge?.date || todayUTC();
    return this.dailyChallenge?.world ?? worldForDailySeed(dailySeed(date));
  }

  private loadLook(): void {
    try {
      const s = JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') as Record<string, unknown>;
      if (typeof s.species === 'string' && SPECIES_ORDER.includes(s.species as Species)) {
        this.species = s.species as Species;
      }
      if (s.gender === 'male' || s.gender === 'female') this.gender = s.gender;
      if (typeof s.skinTone === 'number') this.skinTone = Math.min(4, Math.max(0, s.skinTone | 0));
      if (typeof s.hairIdx === 'number') this.hairIdx = Math.min(3, Math.max(0, s.hairIdx | 0));
      if (typeof s.paintIdx === 'number') this.paintIdx = Math.min(2, Math.max(0, s.paintIdx | 0));
      this.worldId = sanitizeWorldId(s.world, this.worldId);
      if (typeof s.startWeapon === 'string' && s.startWeapon in WEAPONS) this.startWeapon = s.startWeapon as StartWeapon;
      else if (s.loadout === 'spear' || s.loadout === 'atlatl' || s.loadout === 'sling') this.startWeapon = s.loadout; // legacy key
      if (s.mode === 'hunt' || s.mode === 'evolution' || s.mode === 'daily') this.gameMode = s.mode;
      if (typeof s.name === 'string') this.hunterName = s.name.slice(0, 14);
    } catch { /* fresh defaults */ }
    const mode = new URLSearchParams(location.search).get('mode');
    if (mode === 'hunt' || mode === 'evolution' || mode === 'daily') this.gameMode = mode;
    this.worldId = sanitizeWorldId(new URLSearchParams(location.search).get('world'), this.worldId);
    this.dailyChallenge = parseDailyChallenge(location.search);
    if (this.dailyChallenge) this.gameMode = 'daily';
    this.evoChallenge = parseEvolutionChallenge(location.search);
    if (this.evoChallenge && mode === 'evolution') this.gameMode = 'evolution';
    const params = new URLSearchParams(location.search);
    const invite = cleanPartyCode(params.get('party') ?? params.get('join') ?? params.get('code'));
    if (invite.length === 4) this.inviteCode = invite;
  }

  private saveLook(): void {
    localStorage.setItem(LOOK_KEY, JSON.stringify({
      species: this.species, gender: this.gender, skinTone: this.skinTone,
      hairIdx: this.hairIdx, paintIdx: this.paintIdx, startWeapon: this.startWeapon,
      world: this.worldId, mode: this.gameMode, name: this.hunterName,
    }));
  }

  private pick(fn: () => void): void {
    fn(); this.saveLook(); this.syncPreview(); click(); this.renderTitle();
  }

  private syncPreview(): void {
    const self: PreviewMember = { id: selfId, name: this.profile().name, you: true, appearance: this.appearance() };
    const others: PreviewMember[] = [...this.members.values()]
      .filter((m) => m.id !== selfId)
      .map((m) => ({
        id: m.id, name: m.name,
        appearance: m.appearance ?? { species: m.species, gender: 'male', skinTone: 2 },
      }));
    this.preview.setParty([self, ...others]);
    this.pvCap.textContent = this.net
      ? `${others.length + 1} AT THE FIRE · CODE ${this.net.code}`
      : 'THE CAMPFIRE · YOUR HUNTER';
  }

  // ---- title screen ----

  private renderTitle(): void {
    this.main.innerHTML = '';
    const panel = el('div', 'ph-panel');
    panel.append(el('div', 'ph-kicker', 'THE ICE AGE · 40,000 BC'));
    panel.append(el('h1', 'ph-title', 'PRIMAL HUNT'));
    panel.append(el('div', 'ph-rule'));

    const name = el('input', 'ph-input ph-name');
    name.placeholder = 'YOUR HUNTER NAME';
    name.maxLength = 14;
    name.value = this.hunterName;
    name.oninput = () => { this.hunterName = name.value; this.saveLook(); };
    name.onchange = () => this.syncPreview();
    panel.append(name);

    // Mode select: EVOLUTION first. It is the signature fast/funny mode; Hunt and
    // Daily remain one click away.
    const dailyRecord = loadDailyRecord();
    const modeCards = el('div', 'ph-cards');
    (Object.keys(MODES) as GameMode[]).forEach((gm) => {
      const c = el('button', `ph-card${this.gameMode === gm ? ' is-picked' : ''}`);
      c.append(el('div', 'ph-card-title', MODES[gm].title));
      c.append(el('div', 'ph-card-tag', MODES[gm].tag));
      c.append(el('div', 'ph-card-blurb', MODES[gm].blurb));
      if (gm === 'daily') {
        c.append(el('div', 'ph-card-perk', this.dailyChallenge
          ? `TARGET ${this.dailyChallenge.targetMeat} MEAT · ACCEPTED CHALLENGE`
          : dailyRecord ? `TODAY: ${dailyRecord.score} MEAT · PRACTICE OPEN` : 'FIRST RUN COUNTS'));
      }
      c.onclick = () => this.pick(() => { this.gameMode = gm; });
      parallax(c);
      modeCards.append(c);
    });
    panel.append(modeCards);
    if (dailyRecord) panel.append(this.buildDailyResult(dailyRecord));

    if (this.gameMode !== 'evolution') {
      // Species pick is hunt-only (all FIVE hominins): Evolution starts everyone as
      // afarensis and climbs the ladder. Compact 5-card row, ladder fiction reused.
      const cards = el('div', 'ph-cards ph-cards-species');
      SPECIES_ORDER.forEach((sp) => {
        const c = el('button', `ph-card ph-card-sp${this.species === sp ? ' is-picked' : ''}`);
        c.append(el('div', 'ph-card-title', SPECIES[sp].title));
        c.append(el('div', 'ph-card-tag', SPECIES[sp].tag));
        c.append(el('div', 'ph-card-blurb', SPECIES[sp].blurb));
        c.append(el('div', 'ph-card-perk', huntPerk(sp).label));
        c.onclick = () => this.pick(() => { this.species = sp; });
        parallax(c);
        cards.append(c);
      });
      panel.append(cards);
    } else {
      if (this.evoChallenge) panel.append(this.buildEvoChallenge(this.evoChallenge));
      const ladder = el('div', 'ph-card-blurb ph-center',
        'THE LADDER — AFARENSIS · ERECTUS · HEIDELBERGENSIS · NEANDERTHAL · SAPIENS');
      panel.append(ladder, el('div', 'ph-card-blurb ph-center',
        'ROCK → CLUB → SPEAR → HEAVY SPEAR → BOW · MELEE DEATHS DEMOTE'));
    }
    const evoPicked = this.gameMode === 'evolution';
    const dailyPicked = this.gameMode === 'daily';
    const solo = el('button', 'ph-btn ph-btn-primary',
      evoPicked ? 'BEGIN EVOLUTION'
        : dailyPicked && this.dailyChallenge ? `BEAT ${this.dailyChallenge.targetMeat} MEAT`
          : dailyPicked ? "HUNT TODAY'S STEPPE" : 'HUNT ALONE');
    solo.onclick = () => { click(); this.begin(null); };
    const quickHunt = el('button', 'ph-btn ph-btn-quiet', 'HUNT ALONE');
    quickHunt.onclick = () => {
      click();
      this.gameMode = 'hunt';
      this.saveLook();
      this.begin(null);
    };
    const create = el('button', 'ph-btn', 'CREATE PARTY');
    create.onclick = () => {
      click(); this.enterParty(randomCode());
    };

    const joinRow = el('div', 'ph-join-row');
    const code = el('input', 'ph-input ph-code-input');
    code.placeholder = 'CODE';
    code.maxLength = 4;
    code.oninput = () => { code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''); };
    const join = el('button', 'ph-btn', 'JOIN PARTY');
    const tryJoin = (): void => {
      if (code.value.length !== 4) { this.flash('PARTY CODE IS 4 LETTERS'); return; }
      click(); this.enterParty(code.value);
    };
    join.onclick = tryJoin;
    code.onkeydown = (e) => { if (e.key === 'Enter') tryJoin(); };
    joinRow.append(code, join);

    const actions = el('div', 'ph-actions');
    actions.append(solo);
    if (evoPicked) actions.append(quickHunt);
    if (!dailyPicked) actions.append(create, joinRow);
    panel.append(actions);
    panel.append(this.buildCustomize());
    panel.append(el('div', 'ph-flash'));
    panel.append(el('div', 'ph-foot', this.gameMode === 'evolution'
      ? 'EVOLUTION FIRST · CLUBBED PLAYERS DEVOLVE · FIRST SAPIENS KILL WINS'
      : this.gameMode === 'daily'
        ? 'DAILY HUNT · SAME VARIABLE SEED WORLDWIDE · FIRST RUN SAVES, REPLAYS ARE PRACTICE'
      : '2–8 HUNTERS · SAME SPECIES = ONE TRIBE · MIXED = RIVAL TRIBES'));
    this.main.append(panel);
  }

  private buildDailyResult(rec: DailyRecord): HTMLElement {
    const params = dailyShareParams(rec);
    const wrap = el('div', 'ph-daily-result');
    wrap.append(el('div', 'ph-daily-score', `TODAY'S SAGA · ${rec.score} MEAT`));
    const links = el('div', 'ph-daily-links');
    const saga = el('a', 'ph-daily-link', 'VIEW SAGA');
    saga.href = `/api/share-daily?${params}`;
    saga.target = '_blank';
    saga.rel = 'noopener';
    const challenge = el('a', 'ph-daily-link', 'CHALLENGE');
    challenge.href = `/api/share-challenge?${params}`;
    challenge.target = '_blank';
    challenge.rel = 'noopener';
    links.append(saga, challenge);
    wrap.append(links);
    return wrap;
  }

  private buildEvoChallenge(ch: EvolutionChallengeTarget): HTMLElement {
    const wrap = el('div', 'ph-evo-challenge');
    wrap.append(el('div', 'ph-evo-challenge-k', 'ACCEPTED EVOLUTION DUEL'));
    wrap.append(el('div', 'ph-evo-challenge-title', `HUNT ${ch.ghostName.toUpperCase()}`));
    const detail = [
      `${ch.kills} KILLS`,
      `RUNG ${ch.rung}`,
      ch.rival ? `RIVAL ${ch.rival.toUpperCase()} R${ch.rivalRung}` : '',
      ch.beat ? ch.beat.replace(/-/g, ' ').toUpperCase() : '',
    ].filter(Boolean).join(' · ');
    wrap.append(el('div', 'ph-evo-challenge-detail', detail));
    return wrap;
  }

  private buildCustomize(): HTMLElement {
    const box = el('div', 'ph-custom');
    const row = (label: string, items: HTMLElement[], cls = ''): HTMLElement => {
      const r = el('div', `ph-row ${cls}`.trim());
      r.append(el('div', 'ph-row-label', label));
      const wrap = el('div', 'ph-row-items');
      wrap.append(...items);
      r.append(wrap);
      return r;
    };

    box.append(row('BUILD', GENDERS.map(([g, label, glyph]) => {
      const b = el('button', `ph-gcard${this.gender === g ? ' is-picked' : ''}`);
      b.append(icon(glyph, 'ph-gicon'), el('span', 'ph-gcard-label', label));
      b.onclick = () => this.pick(() => { this.gender = g; });
      return b;
    })));

    box.append(row('SKIN', SKIN_RAMPS[this.species].map((hex, i) => {
      const b = el('button', `ph-swatch${this.skinTone === i ? ' is-picked' : ''}`);
      b.style.background = hex;
      b.onclick = () => this.pick(() => { this.skinTone = i; });
      return b;
    })));

    box.append(row('HAIR', HAIR_DEFS.map((h, i) => {
      const b = el('button', `ph-chip${this.hairIdx === i ? ' is-picked' : ''}`);
      b.style.background = h.hex;
      b.title = h.id.toUpperCase();
      b.onclick = () => this.pick(() => { this.hairIdx = i; });
      return b;
    })));

    box.append(row('WARPAINT', WARPAINTS.map((w, i) => {
      const b = el('button', `ph-chip${w.color ? '' : ' ph-chip-none'}${this.paintIdx === i ? ' is-picked' : ''}`);
      if (w.color) b.style.background = w.color;
      b.title = w.label;
      b.onclick = () => this.pick(() => { this.paintIdx = i; });
      return b;
    })));

    if (this.gameMode !== 'evolution') {
      const activeWorld = this.gameMode === 'daily' ? this.dailyWorld() : this.worldId;
      box.append(row('WORLD', WORLD_IDS.map((id) => {
        const p = WORLD_PRESETS[id];
        const b = el('button', `ph-world-card${activeWorld === id ? ' is-picked' : ''}`);
        b.append(el('span', 'ph-world-title', p.title), el('span', 'ph-world-tag', p.tag));
        b.title = p.blurb;
        b.disabled = this.gameMode === 'daily';
        b.onclick = () => this.pick(() => { this.worldId = id; });
        parallax(b);
        return b;
      }), 'ph-row-world'));
      if (this.gameMode === 'daily') {
        box.append(el('div', 'ph-wcard-tag ph-center ph-wswitch-hint',
          `TODAY'S WORLD — ${WORLD_PRESETS[activeWorld].blurb.toUpperCase()}`));
      }
    }

    // Starting weapon is hunt-only (Evolution's ladder dictates the weapon). Only the
    // iconic five are cards; the rest of the arsenal is on number keys / wheel in-game.
    if (this.gameMode !== 'evolution') {
      box.append(row('START WEAPON', (Object.keys(WEAPONS) as StartWeapon[]).map((wk) => {
        const b = el('button', `ph-wcard${this.startWeapon === wk ? ' is-picked' : ''}`);
        b.append(icon(WEAPONS[wk].svg), el('span', 'ph-wcard-title', WEAPONS[wk].title),
          el('span', 'ph-wcard-tag', WEAPONS[wk].tag));
        b.onclick = () => this.pick(() => { this.startWeapon = wk; });
        parallax(b);
        return b;
      }), 'ph-row-weapons'));
      box.append(el('div', 'ph-wcard-tag ph-center ph-wswitch-hint',
        'ALL WEAPONS SWITCHABLE IN-GAME — 1-7 / WHEEL'));
    }

    return box;
  }

  private flash(msg: string): void {
    const f = this.main.querySelector('.ph-flash');
    if (f) { f.textContent = msg; f.classList.add('is-on'); }
  }

  // ---- party screen ----

  private enterParty(code: string): void {
    const cleanCode = cleanPartyCode(code);
    if (cleanCode.length !== 4) { this.flash('PARTY CODE IS 4 LETTERS'); return; }
    const net = new NetRoom(cleanCode);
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
    if (msg.kind === 'start') {
      if (!this.started) {
        this.gameMode = msg.mode ?? 'hunt'; // host's pick is authoritative
        this.worldId = sanitizeWorldId(msg.world, this.worldId);
        this.begin(this.net);
      }
      return;
    }
    if (msg.kind !== 'hello' && msg.kind !== 'update') return; // pstate is in-game traffic
    this.members.set(from, { ...msg.member, id: from }); // peer id is authoritative
    this.renderRoster();
  }

  private renderParty(): void {
    if (!this.net) return;
    this.main.innerHTML = '';
    const panel = el('div', 'ph-panel');
    panel.append(el('div', 'ph-kicker', this.inviteCode ? 'HUNTING PARTY · INVITE ACCEPTED' : 'HUNTING PARTY · SHARE THIS CODE'));
    const code = el('div', 'ph-code');
    for (const ch of this.net.code) code.append(el('span', 'ph-code-letter', ch));
    panel.append(code, el('div', 'ph-rule'));
    panel.append(this.buildPartyInvite());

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
      click();
      this.renderRoster();
    };
    const start = el('button', 'ph-btn ph-btn-primary ph-start',
      this.gameMode === 'evolution' ? 'BEGIN EVOLUTION' : 'BEGIN HUNT');
    start.onclick = () => {
      if (!this.net?.isHost) return;
      this.net.sendLobby({ kind: 'start', seed: Date.now(), mode: this.gameMode, world: this.worldId });
      this.begin(this.net);
    };
    const leave = el('button', 'ph-btn ph-btn-quiet', 'LEAVE');
    leave.onclick = () => {
      void this.net?.leave();
      this.net = null;
      this.inviteCode = null;
      this.members.clear();
      this.renderTitle();
      this.syncPreview();
    };
    actions.append(ready, start, leave);
    panel.append(actions);
    this.partyFoot = el('div', 'ph-foot');
    panel.append(this.partyFoot);
    this.main.append(panel);
    this.renderRoster();
  }

  private partyInviteUrl(): URL {
    const u = new URL('/', location.origin);
    u.searchParams.set('party', this.net?.code ?? '');
    u.searchParams.set('mode', this.gameMode);
    u.searchParams.set('world', this.gameMode === 'daily' ? this.dailyWorld() : this.worldId);
    if (this.gameMode === 'evolution' && this.evoChallenge) {
      const current = new URLSearchParams(location.search);
      const challenge = current.get('challenge');
      if (challenge) u.searchParams.set('challenge', challenge);
    }
    return u;
  }

  private buildPartyInvite(): HTMLElement {
    const wrap = el('div', 'ph-party-invite');
    const url = this.partyInviteUrl();
    const link = el('a', 'ph-party-link', 'COPY PARTY LINK');
    link.href = url.href;
    link.onclick = async (ev) => {
      ev.preventDefault();
      click();
      try {
        if (navigator.share) await navigator.share({
          title: 'Join my Primal Hunt party',
          text: `Join my Primal Hunt party: ${this.net?.code ?? ''}`,
          url: url.href,
        });
        else await navigator.clipboard.writeText(url.href);
        this.flash('PARTY LINK COPIED');
      } catch {
        this.flash(url.href);
      }
    };
    wrap.append(link, el('div', 'ph-party-link-hint', url.href.replace(location.origin, '')));
    return wrap;
  }

  private renderRoster(): void {
    if (!this.roster || !this.net) return;
    const all = [...this.members.values()];
    this.roster.innerHTML = '';

    if (this.gameMode === 'evolution') {
      // FFA: no tribes — every hominin climbs the ladder alone. Bots fill to 12 at boot.
      this.roster.append(el('div', 'ph-team-mode is-rivals', 'EVERY HOMININ FOR THEMSELVES'));
      const col = el('div', 'ph-team-col');
      col.append(el('div', 'ph-team-head',
        `${all.length} HUNTER${all.length === 1 ? '' : 'S'} · BOTS FILL TO 12`));
      for (const m of all) {
        const row = el('div', 'ph-member');
        row.append(el('span', 'ph-member-name', m.name + (m.id === selfId ? ' (YOU)' : '')));
        if (m.id === this.net.host) row.append(el('span', 'ph-member-host', 'LEADER'));
        row.append(el('span', `ph-member-ready${m.ready ? ' is-on' : ''}`, m.ready ? 'READY' : '—'));
        col.append(row);
      }
      this.roster.append(col);
      this.afterRoster(all);
      return;
    }

    const teams = previewTeams(all);
    this.roster.append(el('div', `ph-team-mode${teams.coop ? '' : ' is-rivals'}`,
      teams.coop ? 'ONE TRIBE — HUNT TOGETHER' : 'RIVAL TRIBES — MOST MEAT WINS'));

    // N-way: one column per distinct species present (every distinct species = a tribe).
    const cols = el('div', 'ph-team-cols');
    for (const { species: sp, members } of teams.tribes) {
      const col = el('div', 'ph-team-col');
      col.append(el('div', 'ph-team-head', SPECIES[sp].title));
      for (const m of members) {
        const row = el('div', 'ph-member');
        row.append(el('span', 'ph-member-name', m.name + (m.id === selfId ? ' (YOU)' : '')));
        if (m.id === this.net.host) row.append(el('span', 'ph-member-host', 'LEADER'));
        row.append(el('span', 'ph-member-weapon', (m.loadout ?? 'spear').toUpperCase()));
        row.append(el('span', `ph-member-ready${m.ready ? ' is-on' : ''}`, m.ready ? 'READY' : '—'));
        col.append(row);
      }
      cols.append(col);
    }
    this.roster.append(cols);
    this.afterRoster(all);
  }

  private afterRoster(all: LobbyMember[]): void {
    if (!this.net) return;

    const start = this.main.querySelector<HTMLButtonElement>('.ph-start');
    if (start) start.style.display = this.net.isHost ? '' : 'none';
    if (this.partyFoot) {
      const readyCount = all.filter((m) => m.ready).length;
      this.partyFoot.textContent = this.net.isHost
        ? `${all.length} HUNTER${all.length === 1 ? '' : 'S'} · ${readyCount} READY · YOU LEAD THE HUNT`
        : `${all.length} HUNTER${all.length === 1 ? '' : 'S'} · ${readyCount} READY · WAITING FOR THE LEADER`;
    }
    this.syncPreview();
  }

  private begin(net: NetRoom | null): void {
    if (this.started) return;
    this.started = true;
    this.preview.dispose();
    this.root.remove();
    this.onStart({
      net: this.gameMode === 'daily' ? null : net,
      self: this.profile(),
      startWeapon: this.startWeapon,
      world: this.gameMode === 'daily' ? this.dailyWorld() : this.worldId,
      mode: this.gameMode,
      challenge: this.gameMode === 'daily' ? this.dailyChallenge : null,
      evoChallenge: this.gameMode === 'evolution' ? this.evoChallenge : null,
    });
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
