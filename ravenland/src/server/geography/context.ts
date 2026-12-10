import { dateKey } from '../../lib/calendar';
import {geographicSourceAudit,geographicProvenanceConflict,minorFeatureOrigin} from './features';
import type { SqliteCampaignRepository } from '../sqlite';
import type { Session } from '../../lib/types';
import type { GeoHex } from '../../lib/map/types';
import type { Memory } from '../../lib/ai/schema';
import type { CharacterPrincipal } from '../character-access';
import { tableGM } from '../narrative/authority';
import { SqliteMemoryRepository } from '../ai/memory';
import { directionBetween } from '../../lib/journey/quarter-engine';
import { movementClass, visitedHexes } from '../../lib/journey/expedition';
import { calendarView } from '../../lib/campaign-calendar';
import { simpleMode } from '../gameplay/simple-mode';
import { currentWeather } from '../transitions/weather';
export const GEOGRAPHY_CONTEXT_BYTES = 18 * 1024;
const order = ['North', 'Northeast', 'Southeast', 'South', 'Southwest', 'Northwest'];
const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const norm = (v: string) => v.normalize('NFKC').toLowerCase().replace(/^(?:village|castle|ruins?|dungeon)\s*[-–:]\s*/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clip = (v: string, n = 240) => v.slice(0, n);
const generic = new Set(['village', 'castle', 'ruins', 'dungeon', 'forest', 'dark forest', 'mountains', 'landmark', 'unknown']);
const active = (m: Memory) => !['archived', 'rejected'].includes(m.status) && !m.targetMemoryId;
const canon = (m: Memory) => ['approved', 'corrected'].includes(m.status);
const geographic = (m: Memory) => m.category === 'Location' || m.category === 'Rumor' || m.category === 'Discovery' || m.category === 'Secret' && m.hexIds.length > 0;
const water = (t: string | null) => /^(?:ocean|lake|lake\/river|river)$/i.test(t ?? '');
function read(repo: SqliteCampaignRepository, id: string) {
    const r = repo.get(id);
    if (!r)
        throw Error('Campaign not found.');
    return r.session;
}
function lookups(repo: SqliteCampaignRepository) {
    const get = repo.db.prepare('SELECT public_data FROM geography_hexes WHERE coordinate=?');
    const next = repo.db.prepare('SELECT to_hex FROM geography_edges WHERE from_hex=? ORDER BY to_hex');
    const hex = (id: string) => { const row = get.get(id); return row ? JSON.parse(String(row.public_data)) as GeoHex : null; };
    const adjacent = (id: string) => {
        const origin = hex(id);
        if (!origin)
            return [];
        return next.all(id).flatMap(r => { const h = hex(String(r.to_hex)); return h ? [{ h, direction: directionBetween(origin, h) }] : []; }).sort((a, b) => order.indexOf(a.direction) - order.indexOf(b.direction) || cmp(a.h.coordinate, b.h.coordinate));
    };
    return { hex, adjacent };
}
function bearing(a: GeoHex, b: GeoHex) { const x = b.column - a.column, y = (b.row * 2 + b.column % 2) - (a.row * 2 + a.column % 2); return x === 0 ? (y === 0 ? 'Here' : y < 0 ? 'North' : 'South') : y === 0 ? (x > 0 ? 'East' : 'West') : x > 0 ? (y < 0 ? 'Northeast' : 'Southeast') : (y < 0 ? 'Northwest' : 'Southwest'); }
function local(repo: SqliteCampaignRepository, from: string, radius: number) {
    const geo = lookups(repo), origin = geo.hex(from);
    if (!origin)
        return { origin: null, nodes: [], geo };
    const nodes = [{ hex: origin, distance: 0, path: [] as string[], firstDirection: 'Here' }], seen = new Set([from]);
    for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.distance >= radius)
            continue;
        for (const { h, direction } of geo.adjacent(n.hex.coordinate)) {
            if (seen.has(h.coordinate))
                continue;
            seen.add(h.coordinate);
            nodes.push({ hex: h, distance: n.distance + 1, path: [...n.path, h.coordinate], firstDirection: n.distance ? n.firstDirection : direction });
        }
    }
    return { origin, nodes: nodes.sort((a, b) => a.distance - b.distance || cmp(a.hex.coordinate, b.hex.coordinate)).slice(0, 37), geo };
}
export interface GeographicHex {
    origin:'mapped';
    coordinate: string;
    terrain: string | null;
    region: string | null;
    distance: number;
    bearing: string;
    firstDirection: string;
    path: string[];
    routes: string[];
    waterways: string[];
    charted: boolean;
    visited: boolean;
    movement: ReturnType<typeof movementClass>;
    constraints: string[];
    description: string;
    locations: {
        id: string;
        name: string;
        status: string;
        origin:'campaign-established';
        notes: string;
    }[];
}
function publicMemories(repo: SqliteCampaignRepository, id: string) { return new SqliteMemoryRepository(repo).list(id, false).filter(m => active(m) && canon(m)); }
function recognizedNames(s: Session, memories: Memory[]) { return new Set([norm(s.campaign.location), ...(s.locations ?? []).map(l => norm(l.name)), ...(s.discoveries ?? []).map(d => norm(d.title)), ...memories.filter(geographic).map(m => norm(m.title))]); }
// Older automatic site captures attached the narration hex, not verified site coordinates.
export function geographicMemoryHexes(s:Session,m:Memory){
 if(m.provenance?.generatedBy!=='shared-gm'||!['Location','Rumor'].includes(m.category))return m.hexIds;
 const named=(name:string)=>norm(name)===norm(m.title);
 return [...new Set([...(s.locations??[]).filter(l=>named(l.name)).map(l=>l.hex),...(s.discoveries??[]).filter(d=>named(d.title)).map(d=>d.coordinate),...(named(s.campaign.location)?[s.campaign.hex]:[])])];
}
// This index stays on the server. It is NEVER serialized into narrator context.
export function geographicPrivacy(repo: SqliteCampaignRepository, id: string) {
    const s = read(repo, id), store = new SqliteMemoryRepository(repo), publicRecords = publicMemories(repo, id), known = recognizedNames(s, publicRecords);
    const records = store.list(id, true).filter(m => active(m) && m.visibility === 'GM Only' && geographic(m) && !(m.provenance?.generatedBy === 'phase73-world' && s.locations?.some(l => l.id === m.source?.id)));
    const map = repo.db.prepare('SELECT public_data FROM geography_hexes ORDER BY coordinate').all().map(r => JSON.parse(String(r.public_data)) as GeoHex);
    for (const h of map)
        for (const name of [h.region ?? '', ...h.routes, ...h.waterways])
            if (name)
                known.add(norm(name));
    const labels = [...records.map(m => m.title), ...map.flatMap(h => h.printedFeatures)];
    const publicText = [...publicRecords.map(m => m.title + ' ' + m.summary), ...s.journal.filter(j => j.knowledge?.visibility !== 'GM Only' && j.knowledge?.review !== 'archived').map(j => j.title + ' ' + j.text), ...s.messages.filter(m => m.role === 'gm' && m.provider !== 'application').slice(-48).map(m => m.text)].join('\n');
    const normalizedPublicText = norm(publicText);
    const blocked = [...new Set(labels.map(norm).filter(n => n.length >= 4 && !generic.has(n) && !known.has(n) && !normalizedPublicText.includes(n)))].sort(cmp);
    return { blocked, privateIds: new Set(records.map(m => m.id)), records };
}
export function geographicContext(repo: SqliteCampaignRepository, id: string, options: {
    radius?: number;
    query?: string;
} = {}) {
    const radius = options.radius ?? 2;
    if (!Number.isInteger(radius) || radius < 1 || radius > 3)
        throw Error('Geographic radius must be one, two or three hexes.');
    const s = read(repo, id), { origin, nodes, geo } = local(repo, s.campaign.hex, radius), hexes = new Set(nodes.map(n => n.hex.coordinate)), memories = publicMemories(repo, id);
    const charted = new Set(s.exploration?.explored ?? []), visited = visitedHexes(s);
    for (const l of s.journey?.log ?? [])
        if (l.kind === 'travel') {
            visited.add(l.before.hex);
            visited.add(l.after.hex);
        }
    const project = (n: typeof nodes[number]): GeographicHex => {
        const h = n.hex, locations = (s.locations ?? []).filter(l => l.hex === h.coordinate).slice(0, 4).map(l => ({ id: l.id, name: clip(l.name, 100), status: l.status, origin:'campaign-established' as const, notes: clip(l.notes, 180) }));
        const movement = movementClass(h.terrain), constraints: string[] = [];
        if (movement === 'Blocked')
            constraints.push('Ordinary hiking blocked');
        if (movement === 'Water')
            constraints.push('Requires verified water/crossing capability');
        if (movement === 'Unknown')
            constraints.push('Movement classification unknown');
        if (h.waterways.length)
            constraints.push('Recorded waterway; border/crossing/ford not verified');
        if (h.printedFeatures.some(f => /iron lock/i.test(f)))
            constraints.push('Recorded barrier blocks ordinary travel');
        return { origin:'mapped', coordinate: h.coordinate, terrain: h.terrain ? clip(h.terrain, 50) : null, region: h.region ? clip(h.region, 80) : null, distance: n.distance, bearing: origin ? bearing(origin, h) : 'Unknown', firstDirection: n.firstDirection, path: n.path, routes: h.routes.slice(0, 3).map(v => clip(v, 80)), waterways: h.waterways.slice(0, 3).map(v => clip(v, 80)), charted: charted.has(h.coordinate) || h.coordinate === s.campaign.hex, visited: visited.has(h.coordinate), movement, constraints, description: clip(locations.filter(l => l.status !== 'Rumored').map(l => l.notes).join('\n'), 360), locations };
    };
    const sorted = nodes.map(project), current = sorted.find(h => h.coordinate === s.campaign.hex) ?? null, adjacent = sorted.filter(h => h.distance === 1).map(h => ({ ...h, direction: h.firstDirection })), nearby = sorted.filter(h => h.distance > 1);
    const routes = (s.journey?.log ?? []).filter(l => l.kind === 'travel' && (hexes.has(l.before.hex) || hexes.has(l.after.hex))).slice(-4).map(l => ({ id: l.id, from: l.before.hex, to: l.after.hex, date: l.before.date, quarter: l.before.quarter, afterDate: l.after.date, afterQuarter: l.after.quarter, summary: clip(l.summary, 360) }));
    const relevant = new Set([...hexes, ...routes.map(r => r.from)]), query = norm(options.query ?? '');
    const memoryPriority = (m: Memory) => (query.includes(norm(m.title)) ? 40 : 0) + (geographicMemoryHexes(s,m).some(h => relevant.has(h)) ? 20 : 0) + (geographic(m) ? 5 : 0) + m.importance;
    const localMemories = memories.filter(m => geographic(m) || m.category === 'NPC' || m.category === 'Quest').filter(m => geographicMemoryHexes(s,m).some(h => relevant.has(h)) || geographicMemoryHexes(s,m).length === 0 && m.importance >= 3 || query.includes(norm(m.title))).sort((a, b) => memoryPriority(b) - memoryPriority(a) || cmp(a.id, b.id)).slice(0, 8);
    const knownLocations = (s.locations ?? []).filter(l => relevant.has(l.hex)).sort((a, b) => cmp(a.id, b.id)).slice(0, 10).map(l => ({ id: l.id, name: clip(l.name, 100), origin:'campaign-established', type: l.type, hex: l.hex, status: l.status, knowledgeKind: l.status === 'Rumored' ? 'rumor' : 'recorded location', notes: clip(l.notes, 260) }));
    const discoveries = (s.discoveries ?? []).filter(d => relevant.has(d.coordinate)).sort((a, b) => cmp(a.coordinate + a.title, b.coordinate + b.title)).slice(0, 6).map(d => ({ hex: d.coordinate, title: clip(d.title, 100), summary: clip(d.text, 240), origin:'campaign-established', knowledgeKind: 'recorded discovery' }));
    const associations = localMemories.filter(m => m.category === 'NPC').slice(0, 4).map(m => ({ id: m.id, name: clip(m.title, 100), recordedHexes: m.hexIds.filter(h => relevant.has(h)).slice(0, 4), associatedNpcIds: m.npcIds.slice(0, 4), summary: clip(m.summary, 240), knowledgeKind: m.knowledgeKind ?? 'unclassified', policy: 'Recorded association, not proof of current presence.' }));
    const sitePositionKnown = (m:Memory) => norm(s.campaign.location)===norm(m.title) || (s.locations??[]).some(l=>norm(l.name)===norm(m.title)) || (s.discoveries??[]).some(d=>norm(d.title)===norm(m.title));
    const narrativePosition = (m:Memory) => m.provenance?.generatedBy==='shared-gm' && ['Location','Rumor'].includes(m.category) && !sitePositionKnown(m);
    const accounts = localMemories.filter(m => m.category !== 'NPC').map(m => ({ id: m.id, title: clip(m.title, 100), hexes: geographicMemoryHexes(s,m).filter(h => relevant.has(h)).slice(0,4), positionPolicy:narrativePosition(m)?'Historical narration recorded the account at a hex; the site coordinate remains unestablished.':'Explicit recorded association; not proof of discovery.', knowledgeKind: m.knowledgeKind ?? (m.category === 'Rumor' ? 'rumor' : 'unclassified'), category: m.category, summary: clip(m.summary, 320), geography:m.geography?{...m.geography,introduction:{...m.geography.introduction,excerpt:clip(m.geography.introduction.excerpt,240)},classification:minorFeatureOrigin(m),source:m.source}:undefined, status: m.status }));
    const journal = s.journal.filter(j => j.knowledge?.visibility !== 'GM Only' && j.knowledge?.review !== 'archived' && (j.knowledge?.hex && relevant.has(j.knowledge.hex) || localMemories.some(m => j.knowledge?.memoryIds.includes(m.id)))).slice(-3).map(j => ({ id: j.id, title: clip(j.title, 100), hex: j.knowledge?.hex, summary: clip(j.text, 240) }));
    const shorelineMap = new Map<string, {
        landHex: string;
        waterHex: string;
        basis: string;
    }>();
    for (const n of nodes)
        for (const { h } of geo.adjacent(n.hex.coordinate)) {
            if (!n.hex.terrain || !h.terrain || !hexes.has(h.coordinate) || water(n.hex.terrain) === water(h.terrain))
                continue;
            const land = water(n.hex.terrain) ? h : n.hex, w = water(n.hex.terrain) ? n.hex : h;
            shorelineMap.set(land.coordinate + '|' + w.coordinate, { landHex: land.coordinate, waterHex: w.coordinate, basis: 'Recorded adjacent land/water terrain; no crossing or sightline implied' });
        }
    const w = currentWeather(s);
    const earlierWeatherToday=(s.environment?.weather??[]).filter(old=>old.id!==w?.id && dateKey(old.date,s.environment?.calendar)===dateKey(s.campaign.date,s.environment?.calendar));
    const weather = { status: s.environment?.weatherStatus ?? 'legacy', id: w?.id ?? null, description: clip(w?.description ?? s.campaign.weather, 300), wind: w?.wind ? clip(w.wind, 100) : null, precipitation: w?.precipitation ? clip(w.precipitation, 100) : null, temperature: w?.temperature ? clip(w.temperature, 100) : null, effects: w?.effects.slice(0, 4).map(e => clip(e, 120)) ?? [], modifiers: w?.modifiers.slice(0, 8) ?? [], provenance: w?.provenance ?? 'legacy campaign display', source: w?.provenance === 'reviewed_campaign_protocol' ? clip(w.source,300) : w?.provenance === 'table_gm_manual' ? 'Explicit Table GM weather ruling' : w ? 'Legacy manually established weather' : 'Legacy starting description; not a generated weather receipt', region: w?.region ? clip(w.region,160) : null, cadence: w?.cadence ?? null, temperatureProvenance: w?.temperatureProvenance ? clip(w.temperatureProvenance,240) : null, windProvenance: w?.windProvenance ? clip(w.windProvenance,240) : null, seasonalPhase: w?.hexFlower?.phase ?? null, recordedDate: w?.date ?? null, recordedQuarter: w?.quarter ?? null, changesToday: earlierWeatherToday.slice(-2).map(old=>({id:old.id,quarter:old.quarter,cadence:old.cadence,description:clip(old.description,200),wind:old.wind?clip(old.wind,60):null,precipitation:old.precipitation?clip(old.precipitation,60):null,temperature:old.temperature?clip(old.temperature,60):null,provenance:old.provenance})), changesTruncated: earlierWeatherToday.length>2, policy: 'No weather generated or changed. changesToday contains earlier records, not the active conditions. Visibility/sightlines are not inferred from terrain alone.' };
    const result = { version: 2, audience: 'narrator-public', radius, current, adjacent, nearby, shorelines: [...shorelineMap.values()].slice(0, 12), known: { sourceEvidence:geographicSourceAudit(repo,id,options.query??'',[...hexes]), locations: knownLocations, discoveries, accounts, npcAssociations: associations, routes, journal }, calendar: calendarView(s), weather, season: calendarView(s).season, truncated: false, policy: 'Current/adjacent terrain is map truth, not automatic sight or site discovery. Radius distance is shortest recorded adjacency, not a hiking allowance. Paths are possible graph routes; existing journey rules decide access/time. Rumored locations and unlocated accounts remain uncertain. No invented coordinates for unlocated leads, bridges, settlements or visits. Minor atmospheric fiction creates no mapped fact. GM-only sites are absent from this projection.' };
    // Deterministic hard budget; preserve the current hex and all immediate exits.
    while (Buffer.byteLength(JSON.stringify(result)) > GEOGRAPHY_CONTEXT_BYTES) {
        result.truncated = true;
        if (result.nearby.length)
            result.nearby.pop();
        else if (result.known.accounts.length)
            result.known.accounts.pop();
        else if (result.known.discoveries.length)
            result.known.discoveries.pop();
        else if (result.known.sourceEvidence.length)
            result.known.sourceEvidence.pop();
        else if (result.known.journal.length)
            result.known.journal.pop();
        else if (result.known.locations.length)
            result.known.locations.pop();
        else if (result.known.routes.length)
            result.known.routes.pop();
        else if (result.known.npcAssociations.length)
            result.known.npcAssociations.pop();
        else {
            for (const h of [...(result.current ? [result.current] : []), ...result.adjacent]) {
                h.locations = [];
                h.description = '';
                h.routes = h.routes.map(v => clip(v, 40));
                h.waterways = h.waterways.map(v => clip(v, 40));
            }
            result.shorelines = [];
            if (Buffer.byteLength(JSON.stringify(result)) > GEOGRAPHY_CONTEXT_BYTES)
                throw Error('Geographic context exceeds its bounded payload budget.');
            break;
        }
    }
    return result;
}
export function geographicGMContext(repo: SqliteCampaignRepository, id: string, p: CharacterPrincipal | null, radius = 2) {
    if (!p?.grants.some(g => g.campaignId === id) || !tableGM(repo, id, p).isTableGM)
        throw Error('Actual Table GM geographic access is required.');
    const snapshot = geographicContext(repo, id, { radius }), visible = new Set([snapshot.current?.coordinate, ...snapshot.adjacent.map(h => h.coordinate), ...snapshot.nearby.map(h => h.coordinate)]), privacy = geographicPrivacy(repo, id);
    return { snapshot, gmOnly: privacy.records.filter(m => m.hexIds.some(h => visible.has(h))).slice(0, 8).map(m => ({ id: m.id, title: m.title, hexes: m.hexIds, summary: clip(m.summary, 1200), visibility: 'GM Only', status: m.status })), policy: 'Private adjudication view only. Context access does not authorize discovery or publication.' };
}
export function redactGeographicContext(repo: SqliteCampaignRepository, id: string, value: unknown) {
    if (!simpleMode(repo, id))
        return value;
    const privacy = geographicPrivacy(repo, id), contains = (v: string) => privacy.blocked.some(n => norm(v).includes(n));
    const scrub = (v: unknown, key = ''): unknown => {
        if (key === 'input')
            return v; // Preserve the actual player's message; it is not canonical evidence.
        if (typeof v === 'string')
            return contains(v) ? '[Unrevealed geographic reference withheld]' : v;
        if (Array.isArray(v))
            return v.filter(x => !(x && typeof x === 'object' && privacy.privateIds.has(String((x as {
                id?: string;
            }).id)))).map(x => scrub(x));
        if (v && typeof v === 'object') {
            if ((v as {
                role?: string;
            }).role === 'player')
                return v;
            return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x, k)]));
        }
        return v;
    };
    return scrub(value);
}
export function geographicDisclosureConflict(repo: SqliteCampaignRepository, id: string, reply: unknown, query = "") {
    const text = norm(JSON.stringify(reply)), privacy = geographicPrivacy(repo, id);
    if (privacy.blocked.some(n => text.includes(n)))
        return 'The response disclosed an unrevealed geographic identity. It was withheld; no discovery, Journal entry or image association was recorded.';
    return geographicProvenanceConflict(repo,id,reply as Parameters<typeof geographicProvenanceConflict>[2],query) ?? geographicGroundingConflict(repo, id, reply);
}
function geographicGroundingConflict(repo: SqliteCampaignRepository, id: string, reply: unknown) {
    const r = reply as {
        text?: string;
        knowledge?: {
            memories?: {
                title: string;
                summary: string;
                category: string;
                knowledgeKind: string;
            }[];
        };
    }, s = read(repo, id), snapshot = geographicContext(repo, id), memories = publicMemories(repo, id), names = recognizedNames(s, memories);
    for (const m of r.knowledge?.memories ?? [])
        if (m.category === 'Location' && m.knowledgeKind === 'fact' && /\b(village|settlement|castle|dungeon|fortress|river crossing)\b/i.test(m.title + ' ' + m.summary) && !names.has(norm(m.title)))
            return 'The response presented a new major site as established map truth without an authoritative location record. No location or discovery was recorded.';
    const nodes = [...(snapshot.current ? [snapshot.current] : []), ...snapshot.adjacent, ...snapshot.nearby];
    const established = [...snapshot.known.accounts.filter(a => a.knowledgeKind === 'fact').map(a => a.title + ' ' + a.summary), ...snapshot.known.discoveries.map(d => d.title + ' ' + d.summary)].filter(text => !/\b(claims?|rumou?r|believes?|may|might|could|unconfirmed)\b/i.test(text));
    for (const sentence of (r.text ?? '').split(/[.!?\n]+/)) {
        if (/\b(claims?|rumou?r|reports?|believes?|may|might|could|unconfirmed|if)\b/i.test(sentence))
            continue;
        const m = /\b(?:a|the)\s+(?:(?:wide|broad|swift|deep|old|ancient|stone)\s+){0,2}(river|village|settlement|castle|dungeon|bridge|ford)\s+(?:lies|stands|flows|runs|waits|is)\s+(?:just\s+)?(?:ahead|nearby|north|south|east|west)\b/i.exec(sentence);
        if (!m)
            continue;
        const type = m[1].toLowerCase();
        let supported = false;
        if (type === 'river')
            supported = nodes.some(h => h.waterways.some(w => /river/i.test(w)) || /river/i.test(h.terrain ?? '')) || established.some(text => /\briver\b/i.test(text));
        else if (type === 'bridge' || type === 'ford')
            supported = snapshot.known.locations.some(l => l.status !== 'Rumored' && new RegExp(type, 'i').test(l.name + ' ' + l.notes)) || established.some(text => new RegExp('\\b' + type + '\\b', 'i').test(text));
        else
            supported = snapshot.known.locations.some(l => l.status !== 'Rumored' && (type === 'settlement' || type === 'village' ? l.type === 'Village' : l.type.toLowerCase() === type)) || established.some(text => new RegExp('\\b' + type + '\\b', 'i').test(text));
        if (!supported)
            return 'The response asserted an unsupported major geographic feature nearby. The reply was withheld without changing the map, discovery state or clock.';
    }
    return null;
}
