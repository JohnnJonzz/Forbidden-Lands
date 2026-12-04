import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SqliteCampaignRepository } from '../sqlite';
import type { CharacterPrincipal } from '../character-access';
import { requireCharacterAccess } from '../character-access';
import { tableGM } from '../narrative/authority';
import { AIError } from '../ai/config';
import { SqliteMemoryRepository } from '../ai/memory';
import { villages } from '../campaign-lifecycle';
import { generateVillage } from '../genesis/village';
import { secureDie } from '../combat/engine';
import { SqliteMapStore } from '../map/store';
import { placeSimpleParty } from '../map/simple-position';
import { locationSchema, type KnownLocation } from '../../lib/map/locations';
import { requireProfile } from './profile';
import { simpleMode } from './simple-mode';
import { assertRun } from './test-runs';
import { digest } from './roll-store';
import { writeStationarySession } from './completion';
import { assertCurrentGMTurn, synchronizeOwnedWorldScene } from './gm-turns';

// An intentionally bounded application command vocabulary. Ordinary movement,
// suggestions, quoted examples and hypothetical questions remain conversation.
export function worldIntent(text: string) {
  const t = text.normalize('NFKC').trim();
  if (/^["“'`]|^(?:what|how|why|when|where|who)\b|\b(?:do not|don't|not now|hypothetical|suppose|pretend|example|if we|if you|later)\b/i.test(t)) return null;
  const action = /^(?:(?:please|okay|ok)[,!.]?\s+)?(?:(?:can|could|would|will) you\s+|let['’]s\s+)?(start|begin|place|put|set|introduce|create|generate|add)\b/i.exec(t);
  if (!action) return null;
  const introduce = /introduce|create|generate|add/i.test(action[1]);
  const wilderness = /\bwilderness\b/i.test(t);
  if (!wilderness && !/\b(?:village|settlement)\b/i.test(t)) return null;
  if (introduce && wilderness) return null;
  return {
    kind: wilderness ? 'wilderness' as const : 'village' as const,
    move: !introduce && !/\b(?:without moving|do not move|don't move|stay here)\b/i.test(t),
    existing: /\b(?:existing|established|known)\b/i.test(t),
    fresh: /\bnew (?:random )?(?:village|settlement)\b/i.test(t),
    text: t,
  };
}
const supportedLand = /^(?:plains|forest|dark forest|hills|mountains|high mountains|swamp|marshlands|quagmire|ruins|grassland)$/i;
export function initializeWorld(
  repo: SqliteCampaignRepository,
  c: { campaignId: string; actorId: string; runId: string; operationId: string; text: string },
  principal: CharacterPrincipal | null,
  file?: string,
  die = secureDie,
) {
  const intent = worldIntent(c.text);
  if (!intent) return null;
  z.object({campaignId:z.string().uuid(),actorId:z.string().min(1).max(100),runId:z.string().uuid(),operationId:z.string().uuid(),text:z.string().min(1).max(3000)}).parse(c);
  const profile = requireProfile(repo, file);
  if (profile.campaignId !== c.campaignId || !simpleMode(repo, c.campaignId))
    throw new AIError('world_profile', 'Adventure initialization requires the isolated Simplified AI GM profile.', 403);
  requireCharacterAccess(principal, c.campaignId, c.actorId);
  if (!tableGM(repo, c.campaignId, principal).isTableGM)
    throw new AIError('world_authority', 'Only the assigned Table GM or permitted campaign controller can establish or place an adventure. No location changed.', 403);
  const db = repo.db;
  db.exec('BEGIN IMMEDIATE');
  try {
    assertRun(repo, c.campaignId, c.runId);
    assertCurrentGMTurn();
    const fp = digest({ ...c, player: principal!.playerId });
    const prior = db.prepare('SELECT fingerprint,result_json FROM phase72_commands WHERE campaign_id=? AND operation_id=?').get(c.campaignId, c.operationId);
    if (prior) {
      if (prior.fingerprint !== fp) throw Error('World operation ID reused with different input or identity.');
      db.exec('COMMIT');
      return { ...JSON.parse(String(prior.result_json)), replayed: true };
    }
    const record = repo.get(c.campaignId)!;
    const s = structuredClone(record.session), before = structuredClone(s.campaign);
    const map = new SqliteMapStore(repo), hexes = map.hexes();
    const catalog = villages(repo).filter(v => supportedLand.test(map.lookup(v.hex)?.terrain ?? ''));
    const known = (s.locations ?? []).filter(l => l.type === 'Village' && supportedLand.test(map.lookup(l.hex)?.terrain ?? ''));
    const choose = <T>(items: T[]) => {
      if (!items.length) throw new AIError('world_map', 'No suitable, verified location is available on the installed map. No village or movement was committed.', 409);
      const face = die(items.length);
      if (!Number.isInteger(face) || face < 1 || face > items.length) throw Error('Invalid server random selection.');
      return { item: items[face - 1], face, count: items.length };
    };
    const reference = /\b(?:village|settlement)\s+(?:of|called|named)\s+["“]?([^?!."”]+)/i.exec(intent.text)?.[1]?.trim();
    const named = (name: string) => intent.text.toLocaleLowerCase('en-US').includes(name.toLocaleLowerCase('en-US'));
    let existing = known.filter(l => reference ? l.name.toLowerCase() === reference.toLowerCase() : named(l.name));
    if (existing.length > 1) throw Error('Several recorded villages match that name. Include the hex so the destination is unambiguous.');
    let settlement: KnownLocation | undefined = existing[0];
    const explicitMarkers = catalog.filter(v => v.canonical && (reference ? v.name.toLowerCase() === reference.toLowerCase() : named(v.name)));
    if (reference && !settlement && !explicitMarkers.length) throw Error('That named village is not in the campaign location records or installed map. No location changed.');
    if (explicitMarkers.length > 1 && !settlement) throw Error('Several map villages match that name. Include its canonical name and hex.');
    let marker: ReturnType<typeof villages>[number] | undefined = explicitMarkers[0];
    let selection: { face: number; count: number; method: string };
    let hex: ReturnType<SqliteMapStore['lookup']>;
    if (intent.kind === 'wilderness') {
      const wilderness = hexes.filter(h => supportedLand.test(h.terrain ?? '') && !h.printedFeatures.length && !known.some(l => l.hex === h.coordinate));
      const elsewhere = wilderness.filter(h => h.coordinate !== s.campaign.hex);
      const picked = choose(elsewhere.length ? elsewhere : wilderness);
      hex = picked.item; selection = { face: picked.face, count: picked.count, method: 'uniform server random selection from verified, unoccupied wilderness hexes' };
    } else if (settlement) {
      hex = map.lookup(settlement.hex); selection = { face: 1, count: 1, method: 'explicit existing canonical location' };
    } else if (marker) {
      hex = map.lookup(marker.hex); selection = {face:1,count:1,method:'explicit named canonical map village'};
    } else if (intent.existing) {
      const namedMarkers = catalog.filter(v => v.canonical && (reference ? v.name.toLowerCase() === reference.toLowerCase() : !/\b(?:called|named|of)\b/i.test(intent.text) || named(v.name)));
      const candidates = reference ? known.filter(l => l.name.toLowerCase() === reference.toLowerCase()) : known;
      const picked = choose<{id:string;hex:string}>(candidates.length ? candidates : namedMarkers);
      const selected = picked.item;
      settlement = known.find(l => l.id === selected.id);
      marker = catalog.find(v => v.id === selected.id);
      hex = map.lookup(selected.hex); selection = { face: picked.face, count: picked.count, method: 'uniform server selection from existing recorded or canonical named villages' };
    } else {
      const eligible = catalog.filter(v => !intent.fresh || !known.some(l => l.hex === v.hex));
      const elsewhere = eligible.filter(v => v.hex !== s.campaign.hex);
      const picked = choose(elsewhere.length ? elsewhere : eligible);
      marker = picked.item; hex = map.lookup(marker.hex);
      settlement = known.find(l => l.canonicalLocationId === marker!.id || l.hex === marker!.hex);
      selection = { face: picked.face, count: picked.count, method: 'uniform server random selection from existing reviewed map village markers' };
    }
    if (!hex || !supportedLand.test(hex.terrain ?? '')) throw Error('The selected map hex has no supported authoritative land terrain. No state changed.');
    let generation: ReturnType<typeof generateVillage> | null = null;
    let created = false;
    const stamp = new Date().toISOString();
    if (intent.kind === 'village' && !settlement) {
      if ((s.locations?.length ?? 0) >= 1000) throw Error('The campaign location registry is full. No state changed.');
      generation = generateVillage(repo, c.campaignId, die);
      if (generation.missing || generation.results.length !== 4)
        throw new AIError('world_sources', 'Village creation could not verify the original Gamemaster’s Guide tables: ' + generation.missing + '. Check the indexed original Guide in Rules Library. No settlement or movement was committed.', 409);
      // Creative names and cast are explicitly distinguished from official rolls.
      const prefixes = ['Ash', 'Thorn', 'Raven', 'Crow', 'Moss', 'Iron', 'Mist', 'Briar'];
      const suffixes = ['ford', 'hollow', 'gate', 'mere', 'watch', 'bridge', 'haven', 'fell'];
      const cast = ['Mara', 'Odrin', 'Siv', 'Hald', 'Runa', 'Elda', 'Tova', 'Varr'];
      const draw = (items: string[]) => choose(items).item;
      const name = marker?.canonical ? marker.name : draw(prefixes) + draw(suffixes);
      const npc = { id: randomUUID(), name: draw(cast) + ' ' + draw(prefixes) + 'hand', role: 'a village spokesperson' };
      const witness = { id: randomUUID(), name: draw(cast) + ' ' + draw(prefixes) + 'reed', role: draw(['a charcoal-burner','a rope-maker','keeper of the village bell','a goatherd','a mason','a bone-carver']) };
      const landmark = draw(['a split watchtower above the meeting yard','an ancient stone causeway','a ring of weathered boundary stones','a boarded-up meeting hall','a blighted apple orchard']);
      const id = marker?.id ?? randomUUID();
      settlement = locationSchema.parse({ id, ...(marker ? { canonicalLocationId: marker.id } : {}), name, type: 'Village', hex: hex.coordinate,
        status: intent.move ? 'Visited' : 'Rumored', notes: `Established settlement on ${hex.terrain}, marked by ${landmark}. Creative inhabitants: ${npc.name}, ${npc.role}; ${witness.name}, ${witness.role}. Names and roles are campaign fiction, not printed NPC statistics.`,
        discoveredOn: s.campaign.date, quarter: s.campaign.quarter, updatedAt: stamp });
      s.locations = [...(s.locations ?? []), settlement]; created = true;
      const memories = new SqliteMemoryRepository(repo);
      const content = { title: `Settlement foundations — ${name} (${hex.coordinate})`, category: 'Location', knowledgeKind: 'secret', visibility: 'GM Only', importance: 4, storyState: 'active',
        summary: JSON.stringify({ locationId: id, terrain: hex.terrain, generation, landmark, inhabitants: [npc, witness], policy: 'Official generated characteristics are recorded table results. Names, roles and opening dramatization are creative fiction. Frame a concrete problem already in motion from the generated village problem; treat unconfirmed reports as rumors, not solved mysteries. Do not quote private source passages or reveal concealed ruler/problem details as player knowledge.' }),
        characterIds: [], npcIds: [npc.id, witness.id], hexIds: [hex.coordinate], faction: '', quest: '' };
      const memory = memories.propose(c.campaignId, content, { kind: 'record', id }, null, { sourceType: 'campaign_record', sourceId: id, sessionId: c.runId, excerpt: 'Authorized adventure initialization at ' + hex.coordinate, origin: 'Application-maintained', claimType: 'event', visibility: 'GM Only', generatedBy: 'phase73-world' });
      if (!memory) throw Error('Settlement foundations could not be persisted.');
      memories.review(c.campaignId, memory.id, memory.revision, 'approve', 'Routine settlement creation authorized by the Table GM’s conversation request.');
    }
    if (intent.move) {
      placeSimpleParty(repo, s, hex.coordinate);
      if (settlement) {
        s.campaign.location = settlement.name;
        s.locations = (s.locations ?? []).map(l => l.id === settlement!.id ? { ...l, status: 'Visited' as const, updatedAt: stamp } : l);
        settlement = s.locations.find(l => l.id === settlement!.id)!;
      } else s.campaign.location = `${hex.terrain} at ${hex.coordinate}`;
      s.exploration = { enabled: s.exploration?.enabled ?? true, opacity: s.exploration?.opacity ?? .9, explored: [...new Set([...(s.exploration?.explored ?? [before.hex]), hex.coordinate])].sort() };
    }
    const result = { status: 'committed', operation: 'world-initialization', locationId: settlement?.id ?? null, location: settlement ?? null,
      destination: { hex: hex.coordinate, terrain: hex.terrain, region: hex.region }, selection: {...selection,mapSource:JSON.parse(String(db.prepare("SELECT value FROM geography_meta WHERE key='source'").get()?.value ?? 'null'))}, created, moved: intent.move, clock: { date: s.campaign.date, quarter: s.campaign.quarter, hex: s.campaign.hex, location: s.campaign.location },
      publicNotice: intent.move ? `Adventure established at ${s.campaign.location} · ${hex.coordinate}. No time advanced.` : `${settlement!.name} is recorded at ${hex.coordinate}; the party remains at ${s.campaign.hex}.`, replayed: false };
    // Audit contains evidence, but private table results stay out of public map notes.
    db.prepare('INSERT INTO phase72_audit VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(), c.campaignId, principal!.playerId, 'world-initialization', JSON.stringify(before), JSON.stringify({ ...result, generation }), c.text, stamp);
    db.prepare('INSERT INTO phase72_commands VALUES (?,?,?,?)').run(c.campaignId, c.operationId, fp, JSON.stringify(result));
    writeStationarySession(repo, c.campaignId, s);
    synchronizeOwnedWorldScene(repo, c.campaignId, c.operationId);
    db.exec('COMMIT');
    return result;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Bounded internal GM context, backed by existing location and knowledge records.
export function worldContext(repo: SqliteCampaignRepository, id: string, query: string) {
  const s = repo.get(id)!.session;
  const available = new SqliteMemoryRepository(repo).list(id, true)
    .filter(m => m.provenance?.generatedBy === 'phase73-world' && m.source?.kind === 'record' && ['approved', 'corrected'].includes(m.status));
  const mentionedNPCs = new Set(available.filter(m => {
    try {
      const facts = JSON.parse(m.summary);
      return facts.inhabitants?.some((npc: {name:string}) => query.toLowerCase().includes(npc.name.toLowerCase()));
    } catch { return false; } // GM corrections may replace structured prose.
  }).map(m => m.source!.id));
  const locations = (s.locations ?? []).filter(l => l.hex === s.campaign.hex || query.toLowerCase().includes(l.name.toLowerCase()) || mentionedNPCs.has(l.id)).slice(-6);
  const ids = new Set(locations.map(l => l.id));
  return {
    establishedLocations: locations.map(l => ({ ...l, notes: l.notes.slice(0, 2200) })),
    privateSettlementFoundations: available.filter(m => ids.has(m.source!.id))
      .slice(0, 3).map(m => ({ id: m.id, summary: m.summary })),
    policy: 'Only committed location records establish settlements. Rumored is not visited. Private foundations inform GM continuity and hooks, not player knowledge. Proposed destinations never move the party. No prose, memory capture or fictional dawn changes the authoritative clock or map.',
  };
}
