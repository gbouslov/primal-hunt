import { ANIMAL_KINDS, previewTeams, type LobbyMember } from '../src/net/protocol';
import { faunaLayoutForWorld } from '../src/entities/fauna';
import {
  DEFAULT_WORLD_ID, WORLD_IDS, WORLD_PRESETS, sanitizeWorldId, worldForDailySeed,
} from '../src/world/worlds';

const assert = (ok: boolean, msg: string): void => {
  if (!ok) throw new Error(msg);
};

assert(DEFAULT_WORLD_ID === 'ice-valley-v001', `unexpected default world ${DEFAULT_WORLD_ID}`);
assert(WORLD_IDS.length === 4, `expected 4 world variants, got ${WORLD_IDS.length}`);
assert(worldForDailySeed(0) === 'ice-valley-v001', 'daily world seed 0 should map to default');
assert(sanitizeWorldId('pine-basin-v001') === 'pine-basin-v001', 'world sanitizer rejected pine basin');
assert(sanitizeWorldId('bonefield-v001') === 'bonefield-v001', 'world sanitizer rejected bonefield');
assert(sanitizeWorldId('../bad') === DEFAULT_WORLD_ID, 'world sanitizer accepted unsafe id');

for (const id of WORLD_IDS) {
  const p = WORLD_PRESETS[id];
  const l = faunaLayoutForWorld(id);
  assert(p.title.length > 0 && p.tag.length > 0 && p.blurb.length > 0, `missing copy for ${id}`);
  assert(p.vegetation.trees > 0 && p.vegetation.grass > 0, `bad vegetation multipliers for ${id}`);
  assert(l.world === id, `fauna layout did not resolve ${id}`);
  assert(l.hareSpawns.length === 5, `expected 5 hare spawns for ${id}`);
  assert(l.stampede.x0 < -250 && l.stampede.x1 > 250, `stampede lane too narrow for ${id}`);
  assert(l.migration.x0 > 250 && l.migration.x1 < -250, `migration lane too narrow for ${id}`);
  assert(l.migration.atMin <= 12 && l.migration.atJitter <= 5,
    `migration should be a first-30s spectacle for ${id}`);
  assert(Math.abs(l.migration.z) >= 6 && Math.abs(l.migration.z) <= 70,
    `migration should cross near the camp sightline for ${id}`);
}

const layouts = WORLD_IDS.map((id) => faunaLayoutForWorld(id));
assert(new Set(layouts.map((l) => `${l.deerSpawn.x},${l.deerSpawn.z}`)).size === WORLD_IDS.length,
  'world fauna layouts should not share deer spawn centers');
assert(new Set(layouts.map((l) => `${l.bisonSpawn.x},${l.bisonSpawn.z}`)).size === WORLD_IDS.length,
  'world fauna layouts should not share bison spawn centers');
assert(new Set(layouts.map((l) => `${l.stampede.z},${l.migration.z}`)).size === WORLD_IDS.length,
  'world fauna crossing lanes should be distinct');

assert(
  ANIMAL_KINDS.join(',') === 'mammoth,deer,wolf,hare,bison,reindeer',
  `animal wire order changed: ${ANIMAL_KINDS.join(',')}`,
);

const mk = (id: string, species: LobbyMember['species']): LobbyMember => ({
  id, name: id, species, ready: false,
});
const teams = previewTeams([
  mk('a', 'afarensis'), mk('e', 'erectus'), mk('h', 'heidelbergensis'),
  mk('n', 'neanderthal'), mk('s', 'sapiens'),
]);
assert(!teams.coop && teams.tribes.length === 5, `expected five tribe split, got ${teams.tribes.length}`);

console.log(`PASS world variants: ${WORLD_IDS.map((id) => WORLD_PRESETS[id].title).join(' / ')}`);
