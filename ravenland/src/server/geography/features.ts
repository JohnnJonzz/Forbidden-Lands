import { minorMapReferenceFits } from '../../lib/geographic-provenance';
import type { Session, Message } from '../../lib/types';
import type { Memory, MemoryContent } from '../../lib/ai/schema';
import type { KnowledgeCapture } from '../../lib/campaign-knowledge';
import type { SqliteCampaignRepository } from '../sqlite';
import type { GeoHex } from '../../lib/map/types';
import { SqliteMemoryRepository } from '../ai/memory';
export const GEOGRAPHIC_VALIDATOR_VERSION = 'geographic-attribution-v2';
const norm = (v: string) => v.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const words = (v: string) => norm(v).split(' ').filter(w => w.length > 2 && !['the', 'and', 'small', 'narrow', 'local', 'minor', 'distinctive'].includes(w));
const supports = (text: string, feature: string) => words(feature).length > 0 && words(feature).every(w => norm(text).includes(w));
const major = /\b(?:major river|large river|lake|village|settlement|castle|dungeon|fortress|major road|bridge|water travel|crossing penalty|henge boundary)\b/i;
const uncertain = /\b(?:claims?|rumou?r|alleges?|believes?|suspects?|heard|distant|somewhere|unconfirmed|reportedly|might|could)\b/i;
export const geographicRecallQuery = (text: string) => /\b(?:was|were|did|who|when|where|how|explain|recall|remember|remind)\b/i.test(text) && /\b(?:map|mapped|source|origin|previously|earlier|introduced|established|mentioned|described)\b/i.test(text);
const sameKind = (a: string, b: string) => a === b || ['creek', 'stream'].includes(a) && ['creek', 'stream'].includes(b);
const meaningful = /\b(?:follow(?:s|ed|ing)?|cross(?:es|ed|ing)?|investigat\w*|camp(?:ed|ing)?|navigat\w*|recogniz\w*|return(?:s|ed|ing)?|revisit\w*|mark(?:s|ed|ing)?|inspect\w*|examin\w*|approach\w*|trac(?:e|ed|ing)|track(?:s|ed|ing)?|us(?:e|ed|ing))\b/i;
function publicRecords(repo: SqliteCampaignRepository, id: string) { return new SqliteMemoryRepository(repo).list(id, false).filter(m => ['approved', 'corrected'].includes(m.status) && !m.targetMemoryId); }
export function minorFeatureOrigin(m: Memory) { return m.geography ? (m.provenance?.correctedByGM ? (m.knowledgeKind === 'fact' ? 'campaign-established' : 'rumored') : m.geography.origin === 'rumored' && m.geography.confirmation ? 'campaign-established' : m.geography.origin) : undefined; }
export function minorFeatureProblem(s: Session, m: KnowledgeCapture['memories'][number], source: Message) {
    if (!m.geography)
        return null;
    if (m.evidence.source !== 'reply')
        return 'Minor-feature introduction must come from accepted narration, not an unverified player assertion.';
    if (!['Location', 'Rumor'].includes(m.category) || m.knowledgeKind === 'secret' || source.role !== 'gm')
        return 'Minor geographic features require accepted GM narration and a Location or Rumor record.';
    if (!source.text.includes(m.summary) || !supports(m.summary, m.title))
        return 'Minor-feature description must quote its identifying accepted narration exactly.';
    if (major.test(m.summary))
        return 'Major sites, rivers, crossings and travel changes require an existing authorized location mechanism.';
    if (m.geography.extent === 'encountered' && (/\b[A-Z]{1,2}\d{2}\b/.test((m.summary + ' ' + (m.geography.relative ?? '')).replaceAll(s.campaign.hex, '')) || /\b(?:distant|beyond this hex|somewhere|glimpsed in the distance)\b/i.test(m.summary)))
        return 'A distant or discussed feature cannot be assigned to the current hex.';
    return null;
}
function observed(m: KnowledgeCapture['memories'][number]) { return m.geography?.extent === 'encountered' && m.knowledgeKind === 'fact' && m.category === 'Location' && !uncertain.test(m.summary) && /\b(?:you|the party)\s+(?:investigate|investigated|cross|crossed|find|found|follow|followed|examine|examined|observe|observed|recognize|recognise|camp|camped)\b/i.test(m.summary); }
// Called only inside the existing accepted-chat capture savepoint. No map or session writes.
export function captureMinorFeature(repo: SqliteCampaignRepository, id: string, s: Session, run: string, m: KnowledgeCapture['memories'][number], source: Message, claims: KnowledgeCapture['geographyClaims'] = []) {
    const p = m.geography!;
    if (minorFeatureProblem(s, m, source))
        return null;
    if (!meaningful.test(m.summary))
        return null; // Ordinary descriptive background is ephemeral.
    const testimony = claims?.find(c => c.source.kind === 'npc' && supports(m.summary, c.feature))?.source;
    const citedWitness = testimony?.kind === 'npc' && npcEvidence(repo, id, m.title).some(e => e.npcId === testimony.npcId && e.messageId === testimony.messageId && e.quote.includes(testimony.quote)) ? { npcId: testimony.npcId, messageId: testimony.messageId, quote: testimony.quote } : undefined;
    const spoken = npcEvidence(repo, id, m.title).find(e => e.messageId === source.id);
    const witness = citedWitness ?? (spoken ? { npcId: spoken.npcId, messageId: spoken.messageId, quote: spoken.quote } : undefined);
    const mapped = claims?.find(c => c.source.kind === 'mapped' && minorMapReferenceFits(p.kind, c.source) && supports(c.source.value, m.title) && mappedSupport(repo, id, c.feature, c.source.hex, c.source.field, c.source.value))?.source;
    const mapReference = mapped?.kind === 'mapped' ? { hex: mapped.hex, field: mapped.field, value: mapped.value } : undefined;
    const store = new SqliteMemoryRepository(repo);
    if (store.list(id, false).some(old => !old.geography && ['Location', 'Rumor', 'Discovery'].includes(old.category) && old.status !== 'archived' && norm(old.title) === norm(m.title)))
        return null; // Do not backfill or relabel older unclassified site identities.
    const rumor = m.category === 'Rumor' || p.extent === 'unlocated' || uncertain.test(m.summary) || /\b(?:says|tells|whispers|replies)\b/i.test(m.summary) || ['claim', 'belief', 'rumor', 'theory'].includes(m.knowledgeKind), hexIds = mapReference ? [mapReference.hex] : rumor ? [] : [s.campaign.hex];
    const existing = store.list(id, false).find(old => old.geography && !old.targetMemoryId && !['archived'].includes(old.status) && (p.referenceId ? old.id === p.referenceId : norm(old.title) === norm(m.title) && sameKind(old.geography.kind, p.kind) && (JSON.stringify(old.hexIds) === JSON.stringify(hexIds) || old.geography.precision === 'unlocated' && observed(m))));
    if (existing) {
        if (existing.geography!.precision === 'unlocated' && !rumor && observed(m) && !existing.locked) {
            const event = { messageId: source.id, excerpt: m.summary.slice(0, 500), date: s.campaign.date, quarter: s.campaign.quarter };
            const update = store.propose(id, { title: existing.title, summary: m.summary, category: existing.category, knowledgeKind: 'fact', visibility: 'Party Known', importance: existing.importance, characterIds: existing.characterIds, npcIds: existing.npcIds, hexIds, faction: existing.faction, quest: existing.quest, storyState: 'active', geography: { ...existing.geography!, precision: 'hex', confirmation: event } }, { kind: 'chat', id: source.id }, existing.id, { sourceType: 'chat', sourceId: source.id, sessionId: run, excerpt: event.excerpt, origin: 'AI-generated', claimType: 'development', visibility: 'Party Known', generatedBy: 'shared-gm-minor-feature' });
            if (update) {
                store.review(id, update.id, update.revision, 'approve', 'Accepted observed minor feature; original rumor introduction retained, no map discovery or travel change.');
                return { memory: store.get(id, existing.id)!, created: true };
            }
        }
        return { memory: existing, created: false };
    }
    if (p.referenceId)
        return null;
    const content: MemoryContent = { title: m.title, summary: m.summary, category: 'Location', knowledgeKind: mapReference ? 'fact' : rumor ? 'rumor' : 'fact', visibility: 'Party Known', importance: m.importance, characterIds: [], npcIds: witness ? [witness.npcId] : [], hexIds, faction: '', quest: '', storyState: 'active', geography: { kind: p.kind, origin: mapReference ? 'mapped' : rumor ? 'rumored' : 'gm-created', precision: mapReference ? 'hex' : rumor ? 'unlocated' : 'hex', relative: p.relative && m.summary.toLowerCase().includes(p.relative.toLowerCase()) ? p.relative : '', ...(mapReference ? { mapReference } : {}), ...(witness ? { testimony: witness } : {}), introduction: { messageId: source.id, excerpt: m.summary.slice(0, 500), date: s.campaign.date, quarter: s.campaign.quarter } } };
    const memory = store.propose(id, content, { kind: 'chat', id: source.id }, null, { sourceType: 'chat', sourceId: source.id, sessionId: run, excerpt: m.summary.slice(0, 500), origin: 'AI-generated', claimType: rumor ? 'statement' : 'event', visibility: 'Party Known', generatedBy: 'shared-gm-minor-feature' });
    if (!memory)
        return null;
    store.review(id, memory.id, memory.revision, 'approve', 'Accepted significant minor narration; origin and introduction retained. No map or discovery mutation.');
    return { memory: store.get(id, memory.id)!, created: true };
}
function mapRecords(repo: SqliteCampaignRepository) { return repo.db.prepare('SELECT public_data FROM geography_hexes ORDER BY coordinate').all().map(r => JSON.parse(String(r.public_data)) as GeoHex); }
export function mappedSupport(repo: SqliteCampaignRepository, id: string, feature: string, hex?: string, field?: string, value?: string) {
    const s = repo.get(id)!.session, known = new Set([...(s.locations ?? []).map(l => norm(l.name)), ...(s.discoveries ?? []).map(d => norm(d.title))]);
    const local = new Set([s.campaign.hex]);
    let front = [s.campaign.hex];
    for (let n = 0; n < 2; n++) {
        front = front.flatMap(from => repo.db.prepare('SELECT to_hex FROM geography_edges WHERE from_hex=? ORDER BY to_hex').all(from).map(r => String(r.to_hex))).filter(h => !local.has(h));
        for (const h of front)
            local.add(h);
    }
    return mapRecords(repo).filter(h => hex ? h.coordinate === hex : local.has(h.coordinate)).some(h => {
        const fields = { terrain: h.terrain ? [h.terrain] : [], routes: h.routes, waterways: h.waterways, printedFeatures: h.printedFeatures.filter(v => known.has(norm(v))) };
        return Object.entries(fields).some(([key, values]) => (!field || field === key) && values.some(v => {
            if (['creek', 'stream', 'brook', 'pool', 'spring', 'river'].includes(norm(feature))) {
                if (key === 'routes' || key === 'terrain' && norm(feature) !== 'river')
                    return false;
                if (key === 'printedFeatures' && (/\b(?:village|castle|ruins?|road|town)\b/i.test(v) || !new RegExp('\\b' + norm(feature) + '\\b', 'i').test(v)))
                    return false;
            }
            return (!value || norm(v) === norm(value)) && supports(v, feature);
        }));
    });
}
// Only original direct dialogue supports an NPC quote; retrospective narration is not dialogue.
function retrospectiveSpeech(text: string, index: number) { const prefix = text.slice(Math.max(text.lastIndexOf('.', index - 1), text.lastIndexOf('\n', index - 1), text.lastIndexOf(';', index - 1)) + 1, index); return /\b(?:recall|remember|previously|earlier|according to|had said|were told|account of)\b/i.test(prefix); }
function directDialogue(text: string, name: string, feature: string, quote?: string) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp('\\b' + escaped + '\\s+(?:says|said|tells? (?:you|the party)|replies|answers|warns|explains|whispers|adds)[,:]?\\s*["“]([^"”]+)["”]', 'gi');
    for (const m of text.matchAll(pattern))
        if (!retrospectiveSpeech(text, m.index!) && supports(m[1], feature) && (!quote || m[1].includes(quote)))
            return m[1];
    // Explicit present-tense reported dialogue is also an original utterance. A retrospective
    // assertion that the NPC previously spoke remains insufficient evidence.
    const reported = new RegExp('\\b' + escaped + '\\s+(?:says|claims|states|tells? (?:you|the party)|explains|warns|points out)[,:]?\\s+(?:that\\s+)?([^\\n.!?]+[.!?]?)', 'gi');
    for (const match of text.matchAll(reported))
        if (!retrospectiveSpeech(text, match.index!) && !/\b(?:earlier|previously|before|had said|already mentioned)\b/i.test(match[1]) && supports(match[1], feature) && (!quote || match[1].includes(quote)))
            return match[1];
    return null;
}
export function geographicNpcSpeech(repo: SqliteCampaignRepository, id: string, speaker: string, feature: string) {
    const s = repo.get(id)!.session;
    return s.messages.filter(m => m.role === 'gm' && m.provider !== 'application').flatMap(m => { const quote = directDialogue(m.text, speaker, feature); return quote ? [{ messageId: m.id, quote: quote.slice(0, 500) }] : []; });
}
function npcEvidence(repo: SqliteCampaignRepository, id: string, feature: string) {
    return publicRecords(repo, id).filter(m => m.category === 'NPC').flatMap(npc => geographicNpcSpeech(repo, id, npc.title, feature).map(e => ({ npcId: npc.id, name: npc.title, ...e }))).slice(-4);
}
export function geographicSourceAudit(repo: SqliteCampaignRepository, id: string, query: string, hexes: string[]) {
    const s = repo.get(id)!.session, terms = [...new Set(query.match(/\b(?:creek|stream|clearing|spring|pool|trail|stones|forest|river|road)\b/gi)?.map(v => v.toLowerCase()) ?? [])].slice(0, 3);
    return terms.map(feature => ({ feature, mapped: mapRecords(repo).filter(h => hexes.includes(h.coordinate)).flatMap(h => [...(h.terrain && supports(h.terrain, feature) ? [{ hex: h.coordinate, field: 'terrain', value: h.terrain }] : []), ...h.waterways.filter(v => supports(v, feature)).map(value => ({ hex: h.coordinate, field: 'waterways', value })), ...h.routes.filter(v => supports(v, feature)).map(value => ({ hex: h.coordinate, field: 'routes', value }))]).slice(0, 6), npcDialogue: npcEvidence(repo, id, feature), priorNarration: s.messages.filter(m => m.role === 'gm' && m.provider !== 'application' && supports(m.text, feature)).slice(-3).map(m => ({ messageId: m.id, excerpt: (m.text.split(/(?<=[.!?])\s+/).find(line => supports(line, feature)) ?? m.text).slice(0, 500), hex: m.sceneContext?.hex ?? null, policy: 'Evidence of narration only; not proof of mapped geography, an earlier NPC statement, observation or crossing.' })), policy: 'Absence means not verified in available records, not proof the feature cannot exist. Never backfill coordinates or testimony from a repeated AI assertion.' }));
}
export function geographicProvenanceConflict(repo: SqliteCampaignRepository, id: string, reply: {
    text: string;
    knowledge?: KnowledgeCapture;
}, query = "") {
    const s = repo.get(id)!.session, store = new SqliteMemoryRepository(repo);
    for (const m of reply.knowledge?.memories ?? [])
        if (m.geography) {
            const problem = minorFeatureProblem(s, m, { id: '', role: 'gm', author: 'GM', text: reply.text });
            if (problem)
                return problem;
            if (m.geography.extent === 'encountered' && store.list(id, false).some(old => !old.geography && ['Location', 'Rumor'].includes(old.category) && old.status !== 'archived' && norm(old.title) === norm(m.title)) && !s.locations?.some(l => norm(l.name) === norm(m.title) && l.status !== 'Rumored') && !s.discoveries?.some(d => norm(d.title) === norm(m.title)))
                return 'An existing unlocated or unclassified site cannot gain coordinates by being renamed a minor feature. Its existing evidence remains authoritative.';
            for (const claim of reply.knowledge?.geographyClaims ?? [])
                if (claim.source.kind === 'mapped' && supports(claim.source.value, m.title)) {
                    if (!minorMapReferenceFits(m.geography.kind, claim.source))
                        return 'That map reference does not establish this kind of minor feature.';
                    if (m.geography.extent === 'encountered' && claim.source.hex !== s.campaign.hex)
                        return 'A mapped feature in another hex does not establish an encounter at the current position.';
                }
            if (m.geography.referenceId) {
                const prior = store.get(id, m.geography.referenceId);
                if (!prior?.geography || !['approved', 'corrected'].includes(prior.status) || !sameKind(prior.geography.kind, m.geography.kind) || prior.hexIds.length && !prior.hexIds.includes(s.campaign.hex))
                    return 'That minor-feature reference is not a public established feature at this location.';
                if (prior.geography.precision === 'unlocated' && m.geography.extent === 'encountered' && !observed(m))
                    return 'A repeated unlocated rumor needs an accepted actual observation before it gains a hex.';
            }
        }
    return geographicSourceAttributionConflict(repo, id, reply, query);
}
// Separate source assertions from privacy, discovery and feature-shape validation.
export function geographicSourceAttributionConflict(repo: SqliteCampaignRepository, id: string, reply: { text: string; knowledge?: KnowledgeCapture }, query = "") {
    for (const claim of reply.knowledge?.geographyClaims ?? []) {
        const ref = claim.source;
        if (ref.kind === 'mapped') {
            if (!mappedSupport(repo, id, claim.feature, ref.hex, ref.field, ref.value))
                return 'The geographic map attribution is unsupported by the referenced public map record.';
        }
        else if (!npcEvidence(repo, id, claim.feature).some(e => e.npcId === ref.npcId && e.messageId === ref.messageId && e.quote.includes(ref.quote)))
            return 'The geographic NPC attribution is not supported by original saved dialogue. Treat it as unverified.';
    }
    return geographicProseConflict(repo, id, reply, query);
}
export const geographicSubjectTerms = (text: string) => [...new Set(text.match(/\b(?:dark forest|creek|stream|brook|clearing|spring|pool|trail|stones|forest|river|road)\b/gi)?.map(v => v.toLowerCase()) ?? [])];
function sourceDenied(clause: string, match: RegExpExecArray) {
    const prefix = clause.slice(0, match.index), suffix = clause.slice(match.index + match[0].length);
    return /\b(?:cannot|can.t|could not|unable to)\s+(?:verify|confirm|establish|find|prove)\b[^;.!?]*$/i.test(prefix)
        || /\b(?:no|without)\s+(?:verified |supporting |reliable )?(?:evidence|proof|confirmation)\b[^;.!?]*$/i.test(prefix)
        || /\b(?:unverified|unconfirmed|uncertain|rumou?r|claims|alleges)\b[^;.!?]*$/i.test(prefix)
        || /\b(?:not|never|isn.t|wasn.t|weren.t)(?:\s+(?:confirmed|verified|supported|recorded|mentioned|described|included|shown|mapped|present|listed))?(?:\s+(?:on|in|from|by|as|a|an|the|your|our|campaign|official|printed))*\s*$/i.test(prefix)
        || /\b(?:no|without)\s+(?:verified |reliable )?$/i.test(prefix)
        || /^\s+(?:(?:is|are|was|were|remains?|seems?)\s+)?(?:unverified|unconfirmed|uncertain|unknown|not (?:verified|confirmed|established|supported|recorded))\b/i.test(suffix)
        || /^\s+(?:no|neither|not any|none)\b/i.test(suffix)
        || /^\s+(?:does|did)\s+not\s+(?:mention|describe|include|confirm|support|verify)\b/i.test(suffix);
}
function establishedFeature(repo: SqliteCampaignRepository, id: string, feature: string) {
    const s = repo.get(id)!.session;
    if (s.locations?.some(l => l.status !== 'Rumored' && supports(l.name + ' ' + l.notes, feature)) || s.discoveries?.some(d => supports(d.title + ' ' + d.text, feature)))
        return true;
    return publicRecords(repo, id).some(m => m.geography?.precision === 'hex' && m.knowledgeKind === 'fact' && supports(m.title + ' ' + m.summary, feature) && s.messages.some(message => message.id === (m.geography!.confirmation ?? m.geography!.introduction).messageId && message.role === 'gm' && message.provider !== 'application' && message.text.includes((m.geography!.confirmation ?? m.geography!.introduction).excerpt)));
}
function geographicProseConflict(repo: SqliteCampaignRepository, id: string, reply: {
    text: string;
    knowledge?: KnowledgeCapture;
}, query: string) {
    const s = repo.get(id)!.session, records = publicRecords(repo, id);
    let antecedents = geographicSubjectTerms(query);
    for (const clause of reply.text.split(/[.!?;\n]+|\b(?:whereas|while|but|however|yet)\b|,\s*(?:and\s+)?(?=(?:your|our|the)\s+(?:campaign\s+)?map\b)/i)) {
        const named = [...records, ...(reply.knowledge?.memories ?? [])].filter(m => m.geography && supports(clause, m.title)).map(m => m.title);
        const mentioned = [...named, ...geographicSubjectTerms(clause)];
        if (mentioned.length)
            antecedents = mentioned;
        const features = mentioned.length ? mentioned : antecedents;
        const map = /\b(?:maps?\s+(?:(?:explicitly|indeed|clearly|actually|already|also|specifically|definitely)\s+){0,4}(?:includes?|shows?|confirms?|records?|marks?|says?|depicts?|lists?|contains?|supports?)|(?:on|from|by|in|according to)\s+(?:the |your |our )?(?:campaign |official |printed )?map|mapped|printed waterway)\b/i.exec(clause);
        const recordClaim = /\b(?:confirmed|verified|corroborated|supported)\s+(?:(?:also|independently|explicitly)\s+)*(?:by|in|through)\s+(?:both )?(?:the |your |our )?(?:campaign|journey|journal|memory)(?:\s+(?:and|or)\s+(?:campaign|journey|journal|memory))?\s+(?:records?|accounts?|history|entries|memories)\b|\bverified geographic landmark\b/i.exec(clause);
        const speakers = new Set(records.filter(m => m.category === 'NPC' && norm(clause).includes(norm(m.title))).map(m => m.title));
        for (const match of clause.matchAll(/\b([A-Z][\p{L}’-]+(?:\s+[A-Z][\p{L}’-]+){0,2})['’]s\s+(?:account|testimony|description|statement|dialogue|story)\b/gu))
            speakers.add(match[1]);
        for (const match of clause.matchAll(/\b([A-Z][\p{L}’-]+(?:\s+[A-Z][\p{L}’-]+){0,2})\s+(?:(?:had|previously|earlier|already|specifically)\s+)*(?:mentioned|described|told|said)\b/gu))
            speakers.add(match[1]);
        for (const feature of features) {
            if (map && !sourceDenied(clause, map) && !(clause.match(/\b[A-Z]{1,2}\d{2}\b/g) ?? [undefined]).every(hex => mappedSupport(repo, id, feature, hex)))
                return 'That feature is not verified by an actual map record. Describe it as GM-created or unverified instead of attributing it to the map.';
            if (recordClaim && !sourceDenied(clause, recordClaim) && !establishedFeature(repo, id, feature))
                return 'Prior AI assertions and journey receipts do not independently verify this geographic feature. Keep its source unverified or identify the original narration.';
            for (const speaker of speakers) {
                const escaped = speaker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const attribution = new RegExp('\\b' + escaped + "(?:['’]s\\s+(?:account|testimony|description|statement|dialogue|story)|\\s+(?:(?:had|previously|earlier|already|specifically)\\s+)*(?:mentioned|described|told|said))\\b", 'i').exec(clause);
                if (attribution && !sourceDenied(clause, attribution) && !directDialogue(clause, speaker, feature) && !geographicNpcSpeech(repo, id, speaker, feature).some(e => (clause.match(/\b(?:boundary|henge|ford|bridge|crossed|north|south|east|west)\b/gi) ?? []).every(detail => norm(e.quote).includes(detail.toLowerCase()))))
                    return 'That earlier NPC statement cannot be verified in the original saved dialogue. Keep the attribution unverified.';
            }
            const historical = /\b(?:earlier (?:narration|description|conversation)|previous (?:narration|description|conversation)|introduced (?:it )?earlier|as described before)\b/i.exec(clause);
            if (historical && !sourceDenied(clause, historical) && !s.messages.some(m => m.role === 'gm' && m.provider !== 'application' && supports(m.text, feature)))
                return 'That earlier geographic narration cannot be verified in saved conversation. Treat its history as unverified.';
        }
    }
    return null;
}
