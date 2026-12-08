import type { SqliteCampaignRepository } from '../sqlite';
import type { Session } from '../../lib/types';
import { requireCharacterAccess, type CharacterPrincipal } from '../character-access';
import { tableGM } from '../narrative/authority';
import type { GeoHex } from '../../lib/map/types';
import { SqliteMapStore } from '../map/store';
import { placeSimpleParty } from '../map/simple-position';
import { directionBetween } from '../../lib/journey/quarter-engine';
import { movementClass, visitedHexes } from '../../lib/journey/expedition';
import { advanceQuarter } from '../../lib/journey/clock';
import { journeyFor } from '../../lib/journey/engine';
import { campaignSeason } from '../../lib/campaign-calendar';
import { travelRules } from '../journey/travel-rules';
import { secureDie } from '../combat/engine';
import { assertCurrentGMTurn, synchronizeOwnedWorldScene } from './gm-turns';
import { digest } from './roll-store';
import { writeStationarySession } from './completion';
import type { attachedChatRolls } from './chat-rolls';
type Rolls = ReturnType<typeof attachedChatRolls>;
type Position = {
    date: string;
    quarter: Session['campaign']['quarter'];
    hex: string;
};
interface Intent {
    id: string;
    input: string;
    latestDeclaration?:string;
    startedAt: string;
    before: Position;
    leader?: string;
    watch?: string;
    direction?: string;
    destination?: string;
    route: string[];
    entered: string[];
    rollIds: string[];
    status: 'waiting' | 'complete' | 'cancelled' | 'interrupted';
    allowance: number;
    geographyFingerprint?: string;
    reason?: string;
    watchRollId?: string;
    mishap?: {
        value: number;
        name: string;
        unresolved: boolean;
    };
    after?: Position;
    rules?: unknown;
    requested?: {
        characterId: string;
        skill: string;
        hex: string;
    }[];
}
const pos = (s: Session): Position => ({ date: s.campaign.date, quarter: s.campaign.quarter, hex: s.campaign.hex });
const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\[saved roll:[^\]]+\]/gi, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function history(repo: SqliteCampaignRepository, id: string, run: string) { return repo.db.prepare("SELECT id,json_extract(packet_json,'$.journey') journey_json FROM phase7_shared_batches WHERE campaign_id=? AND run_id=? AND json_type(packet_json,'$.journey')='object' ORDER BY rowid DESC").all(id, run).flatMap(r => { return [{ operationId: String(r.id), journey: JSON.parse(String(r.journey_json)) as Intent }]; }); }
function latest(repo: SqliteCampaignRepository, id: string, run: string) { return history(repo, id, run)[0]?.journey; }
const directions = ['North', 'Northeast', 'Southeast', 'South', 'Southwest', 'Northwest'];
function neighbors(store: SqliteMapStore, from: string) {
    const a = store.lookup(from);
    if (!a)
        return [];
    return store.edges().filter(([x]) => x === from).flatMap(([, b]) => { const h = store.lookup(b); return h ? [{ direction: directionBetween(a, h), hex: h }] : []; });
}
function known(s: Session, hex: string) { return (s.locations ?? []).filter(l => l.hex === hex).map(l => ({ id: l.id, name: l.name, status: l.status, notes: l.notes.slice(0, 900) })); }
function publicHex(s: Session, h: GeoHex) { return { coordinate: h.coordinate, terrain: h.terrain, region: h.region, routes: h.routes, waterways: h.waterways, locations: known(s, h.coordinate), description: known(s, h.coordinate).filter(l => l.status !== 'Rumored').map(l => l.notes).join('\n').slice(0, 1600) }; }
export function journeyMapContext(repo: SqliteCampaignRepository, id: string) {
    const s = repo.get(id)!.session, store = new SqliteMapStore(repo), h = store.lookup(s.campaign.hex);
    return { current: h ? publicHex(s, h) : null, adjacent: neighbors(store, s.campaign.hex).map(n => ({ direction: n.direction, ...publicHex(s, n.hex) })), weather: s.campaign.weather, season: campaignSeason(s), policy: 'Structured terrain and recorded known locations govern. An empty description means none is authored. Unregistered printed features and private GM notes are deliberately withheld; adjacent records are route facts, not discoveries.' };
}
// Bind at roll creation, never retroactively from player-written numbers or prose.
export function journeyRollConsumed(repo: SqliteCampaignRepository, id: string, run: string, rollId: string) { return history(repo, id, run).some(h => h.journey.rollIds.includes(rollId)); }
export function journeyRollContext(repo: SqliteCampaignRepository, id: string, run: string, character: string, skill: string) {
    const j = latest(repo, id, run), s = repo.get(id)!.session;
    if (!j || j.status !== 'waiting' || !j.route.length || mismatch(j, s))
        return undefined;
    const role = character === j.leader && /^survival$/i.test(skill) ? 'Navigation' as const : character === j.watch && /^scouting$/i.test(skill) ? 'Watch' as const : undefined;
    return role ? { segmentId: j.id, step: j.entered.length, from: s.campaign.hex, target: j.route[j.entered.length], role } : undefined;
}
export function journeyAuthority(repo:SqliteCampaignRepository,id:string,run:string){
 const s=repo.get(id)!.session,j=latest(repo,id,run);const ready=j?.status==='waiting'?s.dice?.find(d=>d.characterId===j.leader&&d.status==='Pending'&&d.phase7?.journey?.segmentId===j.id&&d.phase7.journey.step===j.entered.length&&d.phase7.journey.from===s.campaign.hex&&d.phase7.journey.target===j.route[j.entered.length]&&d.talentEffects?.some(e=>e.ability==='forest-navigation')):undefined;return {verifiedResultWaitingForAttachment:ready?{rollId:ready.id,rolledSuccesses:ready.result.successes,ability:'Path of the Forest',wpAlreadySpent:true,needsAttachment:true}:null,currentHex:s.campaign.hex,committedPrefix:j?.entered??[],pendingTarget:j?.status==='waiting'?j.route[j.entered.length]??j.destination??null:null,status:j?.status??'none',required:j?.requested??[],remainingCapacity:j?.status==='waiting'?Math.max(0,j.allowance-j.entered.length):0,date:s.campaign.date,quarter:s.campaign.quarter,policy:'Only currentHex/committedPrefix describe actual position. pendingTarget is NOT entered. Approaching is not arrival. Neither prose nor a typed talent claim changes these facts.'};
}
export function journeyContext(repo: SqliteCampaignRepository, id: string, run: string) {
    const j = latest(repo, id, run);
    const s = repo.get(id)!.session;
    const routes = (s.journey?.log ?? []).filter(l => l.kind === 'travel' && (l.before.hex === s.campaign.hex || l.after.hex === s.campaign.hex)).slice(-4);
    return { intent: j ?? null, relevantRoutes: routes, policy: 'Only committed entered/after fields authorize completed movement. Waiting/clarification never means a completed quarter. Do not claim hours passed or a quarter completed until status complete/interrupted and after are recorded. Ask only the missing requested roll, once; retain declaration across attachments. Watch is optional and Scouting only detects a threat; it does not grant distance. Never promise no encounter from success. No automatic damage, willpower, inventory or condition changes.' };
}
// Conservative explicit commands only. A location mentioned in conversation is not an instruction.
export function travelDeclaration(text: string, s: Session) {
    const t = text.replace(/\[Saved roll:[^\]]+\]/gi, '').trim();
    if (/^["“'`]|^(?:what|where|when|why|how|who|describe|tell|remind)\b|\b(?:if we|suppose|might|could travel|plan to|tomorrow|later|do not|don't|not yet)\b/i.test(t))
        return null;
    if (!/\b(?:(?:we(?: all)?|the party|our party|everyone)\s+(?:will\s+)?(?:travel|travels|head|heads|hike|hikes|leave|leaves|go|goes|follow|follows|set out|sets out|depart|departing)|let['’]s\s+(?:travel|head|hike|go|leave|follow)|(?:travel|head|hike|continue)\s+(?:north|south|east|west))\b/i.test(t))
        return null;
    const dir = /\b(north[ -]?east|north[ -]?west|south[ -]?east|south[ -]?west|north|south|east|west)\b/i.exec(t)?.[1].replace(/[ -]/g, '');
    const coordinate = /\b(?:to|toward|towards|into|reach)\s+([A-Z][a-zA-Z]?\d{2})\b/i.exec(t)?.[1] ?? [...t.matchAll(/\b([A-Z][a-zA-Z]?\d{2})\b/g)].map(m => m[1]).find(h => h.toLowerCase() !== s.campaign.hex.toLowerCase());
    const loc = (s.locations ?? []).find(l => t.toLowerCase().includes(l.name.toLowerCase()) && new RegExp('(?:toward|towards|to|reach|for)\\s+(?:the\\s+)?' + l.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(t));
    return { direction: dir ? dir[0].toUpperCase() + dir.slice(1).toLowerCase() : undefined, destination: coordinate ?? loc?.hex, text: t };
}
function incompatibleActivity(text: string, s: Session) { return s.characters.some(c => new RegExp('\\b' + c.name.split(' ')[0] + '\\b[^.;]{0,35}\\b(?:forages?|hunts?|rests?|sleeps?|makes? camp|stays? behind|does not hike)\\b', 'i').test(text)); }
function roles(text: string, s: Session) {
    const out: {
        leader?: string;
        watch?: string;
    } = {};
    for (const c of s.characters) {
        const names = [c.name, c.name.split(' ')[0]].sort((a, b) => b.length - a.length);
        for (const name of names) {
            const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (new RegExp('\\b' + escaped + '\\b\\s*(?::|[-–—])?\\s*(?:will\\s+|is\\s+)?(?:lead(?:s|ing)?(?: the way)?|pathfind(?:s|ing)?)\\b', 'i').test(text))
                out.leader = c.id;
            if (new RegExp('\\b' + escaped + '\\b\\s*(?::|[-–—])?\\s*(?:will\\s+|is\\s+)?(?:keep(?:s|ing)? watch|scout(?:s|ing)?)\\b', 'i').test(text))
                out.watch = c.id;
        }
    }
    return out;
}
function route(s: Session, store: SqliteMapStore, id: string, d: {
    direction?: string;
    destination?: string;
}) {
    const origin = store.lookup(s.campaign.hex);
    if (!origin)
        throw Error('The current hex is missing from the authoritative map.');
    if (!store.publicMap(id).calibration?.verified)
        throw Error('The existing map calibration must be verified before travel.');
    let next: GeoHex | undefined;
    if (d.destination) {
        d.destination = store.hexes().find(h => h.coordinate.toLowerCase() === d.destination!.toLowerCase())?.coordinate ?? d.destination;
        if (d.destination === origin.coordinate)
            throw Error('You are already at that hex.');
        next = neighbors(store, origin.coordinate).find(n => n.hex.coordinate === d.destination)?.hex;
        if (!next)
            throw Error('That destination is not an adjacent recorded hex. Which adjacent leg should we take first?');
    }
    else if (d.direction) {
        if (!directions.includes(d.direction))
            throw Error('This map has north, northeast, southeast, south, southwest and northwest edges. Which of the two diagonal routes do you mean?');
        next = neighbors(store, origin.coordinate).find(n => n.direction === d.direction)?.hex;
    }
    if (!next)
        throw Error('Which adjacent direction or known destination should we travel toward?');
    if (d.direction && directionBetween(origin, next) !== d.direction)
        throw Error('The stated direction and destination disagree on the actual map. Which should we follow?');
    const safe = (h: GeoHex) => {
        const c = movementClass(h.terrain);
        if (c === 'Blocked' || h.printedFeatures.some(f => /iron lock/i.test(f)))
            throw Error('That route is blocked to ordinary hiking.');
        if (!['Open', 'Difficult'].includes(c))
            throw Error('That terrain needs a supported water/crossing or other travel procedure; ordinary hiking cannot enter it.');
        if (h.waterways.length)
            throw Error('A recorded waterway needs an established crossing before this route can be resolved.');
        return c;
    };
    const a = safe(origin), b = safe(next);
    const allowance = a === 'Difficult' || b === 'Difficult' ? 1 : 2;
    const hexes = [next.coordinate];
    if (allowance === 2 && !d.destination) {
        const second = neighbors(store, next.coordinate).find(n => n.direction === d.direction)?.hex;
        if (second && movementClass(second.terrain) === 'Open' && !second.waterways.length && !second.printedFeatures.some(f => /iron lock/i.test(f)))
            hexes.push(second.coordinate);
    }
    return { hexes, allowance };
}
function mismatch(j: Intent, s: Session) { return s.campaign.hex !== (j.entered.at(-1) ?? j.before.hex) || s.campaign.date !== j.before.date || s.campaign.quarter !== j.before.quarter; }
function mishap(value: number) {
    if (value <= 12)
        return { name: 'Quicksand', noProgress: true, unresolved: true };
    if (value <= 21)
        return { name: 'Blocked terrain', noProgress: true, unresolved: true };
    if (value <= 26)
        return { name: 'Lost', noProgress: true, unresolved: true };
    if (value <= 32)
        return { name: 'Sprained ankle', noProgress: false, unresolved: true };
    if (value <= 34)
        return { name: 'Torn clothes', noProgress: false, unresolved: true };
    if (value <= 36)
        return { name: 'Landslide', noProgress: false, unresolved: true };
    if (value <= 45)
        return { name: 'Downpour', noProgress: true, unresolved: true };
    if (value <= 52)
        return { name: 'Fog', noProgress: false, unresolved: true };
    if (value <= 54)
        return { name: 'Wasps nest', noProgress: false, unresolved: true };
    if (value <= 61)
        return { name: 'Mosquito swarm', noProgress: false, unresolved: true };
    if (value <= 64)
        return { name: 'Savage animal', noProgress: false, unresolved: true };
    return { name: 'Persistent animal', noProgress: false, unresolved: false };
}
function spend(s: Session) { s.calendarState ??= { anchorDate: s.campaign.date, anchorQuarter: s.campaign.quarter, elapsedQuarters: 0 }; Object.assign(s.campaign, advanceQuarter(s.campaign.date, s.campaign.quarter, s.environment?.calendar)); s.calendarState.elapsedQuarters++; }
function recordRoute(s: Session, j: Intent, summary: string) {
    const travel = journeyFor(s);
    s.journey = travel;
    const item = { id: j.id, kind: 'travel' as const, before: j.before, after: j.after ?? pos(s), summary: summary.slice(0, 5000), at: new Date().toISOString() };
    const index = travel.log.findIndex(l => l.id === j.id);
    if (index < 0)
        travel.log.push(item);
    else
        travel.log[index] = item;
}
function packet(repo: SqliteCampaignRepository, operation: string, journey: Intent, notice: string) { const row = repo.db.prepare('SELECT packet_json FROM phase7_shared_batches WHERE id=?').get(operation)!; const old = JSON.parse(String(row.packet_json)); repo.db.prepare('UPDATE phase7_shared_batches SET packet_json=? WHERE id=?').run(JSON.stringify({ ...old, journey, journeyNotice: notice, journeyPrepared: true }), operation); }
export function prepareJourney(repo: SqliteCampaignRepository, c: {
    campaignId: string;
    actorId: string;
    runId: string;
    operationId: string;
    text: string;
}, rolls: Rolls, principal: CharacterPrincipal | null, die = secureDie) {
    requireCharacterAccess(principal, c.campaignId, c.actorId);
    const db = repo.db;
    db.exec('BEGIN IMMEDIATE');
    try {
        assertCurrentGMTurn();
        const saved = JSON.parse(String(db.prepare('SELECT packet_json FROM phase7_shared_batches WHERE id=?').get(c.operationId)!.packet_json));
        if (saved.journeyPrepared) {
            db.exec('COMMIT');
            return { notice: saved.journeyNotice, intent: saved.journey, replayed: true };
        }
        const s = structuredClone(repo.get(c.campaignId)!.session), store = new SqliteMapStore(repo), previous = latest(repo, c.campaignId, c.runId);
        const declaration = travelDeclaration(c.text, s), suppliedRoles = roles(c.text, s);
        let j = previous ? structuredClone(previous) : undefined;
        let notice = '';
        const finish = (context: unknown) => {
            if (j)
                packet(repo, c.operationId, j, notice);
            db.exec('COMMIT');
            return context;
        };
        if (previous?.status === 'interrupted' && /\b(?:mishap|consequence) (?:is |has been )?resolved\b/i.test(c.text)) {
            if (!tableGM(repo, c.campaignId, principal).isTableGM) {
                notice = 'Only the authorized Table GM may record that the printed mishap consequence is resolved.';
            }
            else {
                j!.status = 'complete';
                j!.mishap!.unresolved = false;
                notice = 'Table GM recorded resolution of the printed mishap. No automatic damage, movement or time applied.';
                db.prepare('INSERT INTO phase72_audit VALUES (?,?,?,?,?,?,?,?)').run(c.operationId, c.campaignId, principal!.playerId, 'journey-mishap-resolution', JSON.stringify(previous), JSON.stringify(j), c.text, new Date().toISOString());
            }
            return finish({ notice, intent: j });
        }
        if (previous?.status === 'waiting' && (incompatibleActivity(c.text, s) || /\b(?:cancel|abandon|stop|stay here|do not travel|don't travel)\b/i.test(c.text))) {
            j!.status = 'cancelled';
            notice = 'Journey cancelled. No movement or time applied.';
            if (j!.entered.length && !mismatch(j!, s)) {
                spend(s);
                j!.after = pos(s);
                notice = 'Travel stopped at the committed partial position; this hiking quarter is now recorded as spent.';
                recordRoute(s, j!, notice);
                writeStationarySession(repo, c.campaignId, s);
                synchronizeOwnedWorldScene(repo, c.campaignId, c.operationId);
            }
            return finish({ notice, intent: j });
        }
        if (!declaration && !rolls.length && !suppliedRoles.leader && !suppliedRoles.watch)
            return finish(journeyContext(repo, c.campaignId, c.runId));
        const all = history(repo, c.campaignId, c.runId), used = new Set(all.flatMap(h => h.journey.rollIds));
        if (rolls.some(r => used.has(r.rollId) && !(j?.status === 'waiting' && j.rollIds.includes(r.rollId)))) {
            notice = 'These saved rolls already belong to a recorded journey. No movement or time was repeated. Declare another leg and use its fresh checks.';
            return finish({ notice, intent: j });
        }
        if (declaration) {
            const duplicate = all.find(h => h.journey.status === 'complete' && (norm(h.journey.input) === norm(c.text)||norm(h.journey.latestDeclaration??'')===norm(c.text)));
            if (duplicate) {
                notice = 'That exact declaration is already recorded. No movement or time was repeated. State a distinct next leg or destination for new travel.';
                return finish({ notice, intent: j });
            }
            if (previous?.status === 'interrupted' && previous.mishap?.unresolved) {
                notice = 'The recorded ' + previous.mishap.name + ' still needs its printed consequence resolved. No further journey was applied.';
                return finish({ notice, intent: j });
            }
            const same = !/\b(?:another|new|next) (?:leg|journey)\b/i.test(c.text) && j?.status === 'waiting' && !mismatch(j, s) && (!declaration.direction || declaration.direction === j.direction) && (!declaration.destination || declaration.destination === j.destination);
            if(same&&j)j.latestDeclaration=c.text;
            if (!same && j?.status === 'waiting' && j.entered.length && !mismatch(j, s)) {
                try {
                    const r = route(s, store, c.campaignId, declaration);
                    j.route = [...j.entered, ...r.hexes.slice(0, Math.max(0, j.allowance - j.entered.length))];
                    j.geographyFingerprint = undefined;
                    j.direction = declaration.direction;
                    j.destination = declaration.destination;
                    j.requested = [];
                }
                catch (e) {
                    notice = (e as Error).message;
                    return finish({ notice, intent: j });
                }
            }
            else if (!same) {
                j = { id: c.operationId, input: c.text, startedAt: new Date().toISOString(), before: pos(s), leader: previous?.leader, watch: previous?.watch, ...declaration, direction:declaration.direction??(!declaration.destination?previous?.direction:undefined), ...suppliedRoles, route: [], entered: [], rollIds: [], status: 'waiting', allowance: 0 };
            }
        }
        if (!j || j.status !== 'waiting')
            return finish(journeyContext(repo, c.campaignId, c.runId));
        if (suppliedRoles.watch && suppliedRoles.watch !== j.watch)
            j.watchRollId = undefined;
        Object.assign(j, suppliedRoles);
        if (mismatch(j, s)) {
            j.status = 'cancelled';
            notice = 'The authoritative scene changed. The earlier journey checks cannot move this new scene; declare the next leg from here.';
            return finish({ notice, intent: j });
        }
        try {
            if (/\b(?:half|less than|only (?:one|two|three|[1-3])) (?:a |an )?(?:quarter|hours?|minutes?)\b/i.test(j.latestDeclaration??j.input))
                throw Error('This handoff records whole hiking quarters. The stated short time is insufficient for an automatic full-quarter journey.');
            const weather = s.environment?.weather.find(w => w.id === s.environment?.currentWeatherId);
            if (weather?.modifiers.some(m => m.activity === 'Lead the Way' && m.value !== 0))
                throw Error('Weather-modified navigation is not supported by this handoff yet. Use the existing Table GM ruling for this leg; the campaign modifier was not silently ignored.');
            if (incompatibleActivity(j.latestDeclaration??j.input, s))
                throw Error('The declared activities do not let the whole party hike together. Who is actually traveling?');
            if (!j.leader)
                throw Error('Who leads the way?');
            if (j.leader === j.watch && s.characters.length > 1)
                throw Error('The pathfinder and lookout must be different travelers. Who keeps watch?');
            if (/\b(?:mounted|horseback|ride|riding|boat|swim|split|leave .*behind)\b/i.test(j.latestDeclaration??j.input))
                throw Error('This handoff supports the whole party hiking on foot. Mounted, water or split-party travel needs its established procedure.');
            const hiking = (s.journey?.log ?? []).filter(l => l.kind === 'travel' && l.before.date === s.campaign.date && (l.after.date !== l.before.date || l.after.quarter !== l.before.quarter)).map(l => l.before.quarter);
            if (new Set(hiking).size >= 2)
                throw Error('A third hiking quarter needs the printed forced-march checks before the party can proceed.');
            const season = campaignSeason(s), dark = s.campaign.quarter === 'Night' || s.campaign.quarter === 'Evening' && season !== 'Summer' || s.campaign.quarter === 'Morning' && season === 'Winter';
            if (dark)
                throw Error('This is a dark travel quarter. Establish the printed navigation penalty and individual footing checks before proceeding; daytime checks cannot silently bypass them.');
            const activeCombat = repo.db.prepare("SELECT 1 FROM combat_encounters WHERE campaign_id=? AND json_extract(state_json,'$.status')='active' LIMIT 1").get(c.campaignId);
            if (activeCombat)
                throw Error('The recorded encounter interrupts travel. Resolve it before proceeding.');
            const rules = travelRules(repo, c.campaignId);
            if (rules.houseReview)
                throw Error('An applicable journey house rule needs its established scoped allowance; official defaults cannot override it.');
            if (j.rules && (j.rules as {
                fingerprint: string;
            }).fingerprint !== rules.fingerprint)
                throw Error('The applicable rules or weather changed since this leg was declared; declare a new leg before using fresh checks.');
            j.rules = rules;
            if (!j.route.length) {
                const r = route(s, store, c.campaignId, j);
                j.route = r.hexes;
                j.allowance = r.allowance;
            }
            const geographyFingerprint = digest({ hexes: [j.before.hex, ...j.route].map(h => store.lookup(h)), edges: [j.before.hex, ...j.route].map(h => neighbors(store, h).map(n => n.hex.coordinate)) });
            if (j.geographyFingerprint && j.geographyFingerprint !== geographyFingerprint)
                throw Error('The route geography changed. Declare a new journey leg before using fresh checks.');
            j.geographyFingerprint = geographyFingerprint;
        }
        catch (e) {
            notice = (e as Error).message;
            j.reason = notice;
            return finish({ notice, intent: j, committed: false });
        }
        j.reason = undefined;
        j.requested = [];
        const fresh = rolls.filter(r => !j!.rollIds.includes(r.rollId)).filter(r => {
            const card = s.dice!.find(d => d.id === r.rollId)!;
            return Date.parse(card.createdAt) >= Date.parse(j!.startedAt) && (!card.phase7?.clock || (card.phase7.clock.date === j!.before.date && card.phase7.clock.quarter === j!.before.quarter)) && !card.combatContext && !card.procedureContext && !card.journeyContext && card.phase7?.journey?.segmentId === j!.id && card.phase7.journey.step === j!.entered.length && card.phase7.journey.from === s.campaign.hex && card.phase7.journey.target === j!.route[j!.entered.length];
        });
        const lookout = fresh.find(r => r.characterId === j!.watch && /^scouting$/i.test(r.result.skill));
        if (lookout) {
            j.watchRollId = lookout.rollId;
            j.rollIds.push(lookout.rollId);
        }
        const visited = visitedHexes(s);
        for (const l of s.journey?.log ?? [])
            if (l.kind === 'travel') {
                visited.add(l.before.hex);
                visited.add(l.after.hex);
            }
        let interrupted = false;
        let noProgress = false;
        for (let step = j.entered.length; step < j.route.length; step++) {
            const target = j.route[step];
            const nav = visited.has(target) ? undefined : fresh.find(r => r.characterId === j!.leader && /^survival$/i.test(r.result.skill) && !j!.rollIds.includes(r.rollId));
            if (!visited.has(target) && !nav) {
                j.requested = [{ characterId: j.leader!, skill: 'Survival', hex: target }];
                notice = `${s.characters.find(ch => ch.id === j!.leader)!.name}: attach a fresh saved Survival roll for entry to ${target}. Keep Watch is optional; attach its Scouting result when a threat requires detection.`;
                break;
            }
            if (nav) {
                j.rollIds.push(nav.rollId);
                if (!(nav.effective?.talents.some(e=>e.ability==='forest-navigation')&&nav.effective.success)&&nav.result.successes === 0) {
                    const value = die(6) * 10 + die(6), m = mishap(value);
                    j.mishap = { value, name: m.name, unresolved: m.unresolved };
                    interrupted = m.unresolved;
                    noProgress = m.noProgress || (m.name === 'Fog' && j.allowance === 1);
                    if (m.name === 'Fog')
                        j.route = j.route.slice(0, Math.max(j.entered.length, j.route.length - 1));
                    notice = `Saved navigation failed: D66 ${value}, ${m.name}. ${m.unresolved ? 'Resolve the printed consequence through ordinary conversation/sheets and existing Table GM rulings; no damage, injury or condition was automatically applied.' : 'An animal follows the travelers; no extra mechanical effect was applied.'}`;
                    if (noProgress || step >= j.route.length)
                        break;
                }
            }
            if (!store.lookup(target) || !neighbors(store, s.campaign.hex).some(n => n.hex.coordinate === target))
                throw Error('The recorded route is no longer a valid adjacent step.');
            placeSimpleParty(repo, s, target);
            s.campaign.location = known(s, target).find(l => l.status !== 'Rumored')?.name ?? target; // Never name an undiscovered printed feature.
            j.entered.push(target);
            s.exploration = { enabled: s.exploration?.enabled ?? true, opacity: s.exploration?.opacity ?? .9, explored: [...new Set([...(s.exploration?.explored ?? [j.before.hex]), target])] };
            s.locations = s.locations?.map(l => l.hex === target && l.status === 'Discovered' ? { ...l, status: 'Visited', updatedAt: new Date().toISOString() } : l);
            if (interrupted)
                break;
        }
        if (j.entered.length === j.route.length || interrupted || noProgress) {
            j.status = interrupted || noProgress ? 'interrupted' : 'complete';
            spend(s);
            j.after = pos(s);
            j.requested = [];
            const summary = `${j.before.hex} → ${j.entered.join(' → ') || j.before.hex}; ${j.before.date} ${j.before.quarter} → ${j.after.date} ${j.after.quarter}; ${s.campaign.terrain}. ${notice || 'Navigation completed; no navigation mishap.'}`;
            recordRoute(s, j, summary);
            // Routine travel is compact existing history. Only consequential mishaps need a visible Journal account.
            if (j.mishap && !s.journal.some(e => e.id === j!.id + ':travel'))
                s.journal.push({ id: j.id + ':travel', title: ('Journey: ' + j.mishap.name).slice(0, 100), text: summary });
            notice = summary;
        }
        if (j.status === 'waiting' && j.entered.length)
            recordRoute(s, j, 'Partial journey: ' + j.before.hex + ' → ' + j.entered.join(' → ') + '. No completed quarter yet.');
        const before = pos(repo.get(c.campaignId)!.session);
        writeStationarySession(repo, c.campaignId, s);
        synchronizeOwnedWorldScene(repo, c.campaignId, c.operationId);
        if (JSON.stringify(before) !== JSON.stringify(pos(s)))
            db.prepare('INSERT INTO phase72_audit VALUES (?,?,?,?,?,?,?,?)').run(c.operationId, c.campaignId, principal!.playerId, 'conversational-journey', JSON.stringify(before), JSON.stringify(j), c.text, new Date().toISOString());
        return finish({ notice, intent: j, committed: j.entered.length > 0 || !!j.after, destination: journeyMapContext(repo, c.campaignId).current });
    }
    catch (e) {
        if (db.isTransaction)
            db.exec('ROLLBACK');
        throw e;
    }
}
