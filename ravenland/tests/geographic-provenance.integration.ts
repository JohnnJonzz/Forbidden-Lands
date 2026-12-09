import type { KnowledgeCapture } from '../src/lib/campaign-knowledge';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, state } from './conversational-journey-fixture';
import { geographicContext, geographicDisclosureConflict, GEOGRAPHY_CONTEXT_BYTES } from '../src/server/geography/context';
import { geographicSourceAudit } from '../src/server/geography/features';
import { SqliteMemoryRepository } from '../src/server/ai/memory';
import { SqliteCampaignRepository } from '../src/server/sqlite';
import { writeStationarySession } from '../src/server/gameplay/completion';
import { sharedConverse } from '../src/server/gameplay/shared-play';
import { orderedTurn } from '../src/server/gameplay/gm-turns';
const description = 'You investigate the Split Pine creek here, following its narrow banks beneath a forked tree.';
const proposal = (text = description, extra: any = {}) => ({ title: 'Split Pine creek', summary: text, category: 'Location', knowledgeKind: 'fact', importance: 4, characterIds: [], npcIds: [], significance: 'discovery', evidence: { source: 'reply', excerpt: text }, geography: { kind: 'creek', extent: 'encountered', relative: 'East of the camp, within this hex' }, ...extra });
const knowledge = (m: any = proposal(), journal = false): KnowledgeCapture => ({ memories: [m], ...(journal ? { journal: { title: 'The Split Pine creek', text: m.summary, visibility: 'Party Known', npcIds: [], decisions: [], discoveries: [m.summary], objectives: [], significance: 'discovery', evidence: { source: 'reply', excerpt: m.summary } } } : {}) });
const records = (f: Awaited<ReturnType<typeof setup>>) => new SqliteMemoryRepository(f.repo).list(f.id, true).filter(m => m.geography && ['approved', 'corrected'].includes(m.status));
const save = (f: Awaited<ReturnType<typeof setup>>, s = state(f)) => { f.repo.db.exec('BEGIN'); writeStationarySession(f.repo, f.id, s); f.repo.db.exec('COMMIT'); };
async function introduce(f: Awaited<ReturnType<typeof setup>>, journal = false) { let calls = 0; const result = await f.say('Investigate the local creek.', async () => { calls++; return { text: description, knowledge: knowledge(proposal(), journal) }; }); assert.equal(result.status, 'planned'); assert.equal(calls, 1); return records(f)[0]; }
test('mapped terrain stays map-backed while a significant accepted creek persists as GM-created with original Journal and source', async () => {
    const f = await setup();
    try {
        const before = structuredClone(state(f)), map = JSON.stringify(f.store.hexes()), edges = JSON.stringify(f.store.edges());
        const m = await introduce(f, true);
        assert.ok(m);
        assert.equal(m.geography!.origin, 'gm-created');
        assert.equal(m.geography!.precision, 'hex');
        assert.equal(m.geography!.relative, ''); // Unsupported optional metadata is not invented directional evidence.
        assert.deepEqual(m.hexIds, ['V09']);
        assert.equal(m.geography!.introduction.messageId, m.source!.id);
        assert.equal(m.geography!.introduction.excerpt, description);
        assert.equal(m.status, 'approved');
        const c = geographicContext(f.repo, f.id, { query: 'Was the creek on the map?' });
        assert.equal(c.current!.origin, 'mapped');
        assert.equal(c.current!.terrain, 'Dark Forest');
        assert.equal(c.known.accounts.find(a => a.id === m.id)!.geography!.classification, 'gm-created');
        assert.deepEqual(c.known.sourceEvidence[0].mapped, []);
        assert.equal(state(f).journal[0].knowledge!.memoryIds[0], m.id);
        assert.deepEqual(state(f).journal[0].knowledge!.sourceMessageIds, [m.source!.id]);
        assert.equal(state(f).journal[0].knowledge!.origin, 'AI-generated');
        assert.equal(JSON.stringify(f.store.hexes()), map);
        assert.equal(JSON.stringify(f.store.edges()), edges);
        for (const key of ['campaign', 'characters', 'dice', 'locations', 'discoveries', 'environment', 'journey'] as const)
            assert.deepEqual(state(f)[key], before[key]);
        const reopened = new SqliteCampaignRepository(f.p.database, { readOnly: true });
        try {
            assert.deepEqual(new SqliteMemoryRepository(reopened).get(f.id, m.id), m);
            assert.equal(geographicContext(reopened, f.id).known.accounts.find(a => a.id === m.id)!.geography!.origin, 'gm-created');
        }
        finally {
            reopened.close();
        }
    }
    finally {
        f.close();
    }
});
test('repeated and retried feature descriptions reuse stable identity and original provenance without Journal spam', async () => {
    const f = await setup();
    try {
        const m = await introduce(f, true), command = f.command('Examine the Split Pine creek again.'), text = 'You recognize the Split Pine creek beneath the forked tree and examine the bank.';
        let calls = 0;
        const send = () => sharedConverse(f.repo, command, f.principal, f.file, async () => { calls++; return { text, knowledge: knowledge(proposal(text, { geography: { kind: 'stream', extent: 'encountered', referenceId: m.id } }), true) }; });
        assert.equal((await send()).status, 'planned');
        assert.equal((await send()).status, 'planned');
        assert.equal(calls, 1);
        assert.equal(records(f).length, 1);
        assert.deepEqual(records(f)[0], m);
        assert.equal(state(f).journal.length, 1);
    }
    finally {
        f.close();
    }
});
test('trivial atmosphere and background-only feature proposals do not flood memory', async () => {
    const f = await setup();
    try {
        await f.say('Was this creek introduced earlier?', async () => ({ text: 'A possible example description: ' + description, knowledge: knowledge(proposal(), true) }));
        for (const text of ['Birdsong mingles with cool air and ordinary moss.', 'The Split Pine creek murmurs softly in the background.'])
            await f.say('Describe the quiet forest.', async () => ({ text, ...(text.includes('creek') ? { knowledge: knowledge(proposal(text), true) } : {}) }));
        assert.equal(records(f).length, 0);
        assert.equal(state(f).journal.length, 0);
        assert.equal(state(f).campaign.hex, 'V09');
    }
    finally {
        f.close();
    }
});
test('rumor and relative direction never become a precise neighboring hex or observation', async () => {
    const f = await setup();
    try {
        const text = 'A hunter claims the Split Pine creek is somewhere east; you hope to follow it one day.';
        await f.say('Listen to the hunter.', async () => ({ text, knowledge: knowledge(proposal(text, { knowledgeKind: 'rumor', geography: { kind: 'creek', extent: 'unlocated', relative: 'Somewhere east' } })) }));
        const m = records(f)[0];
        assert.equal(m.geography!.origin, 'rumored');
        assert.equal(m.geography!.precision, 'unlocated');
        assert.deepEqual(m.hexIds, []);
        const repeated = 'The Split Pine creek remains part of the account you discussed.';
        const retry = await f.say('Discuss the rumor again.', async () => ({ text: repeated, knowledge: knowledge(proposal(repeated, { geography: { kind: 'creek', extent: 'encountered', referenceId: m.id } })) }));
        assert.equal(retry.status, 'provider_error');
        assert.deepEqual(records(f)[0], m);
        await f.say('Investigate the creek here.', async () => ({ text: description, knowledge: knowledge(proposal(description, { geography: { kind: 'creek', extent: 'encountered', referenceId: m.id } })) }));
        const confirmed = records(f)[0];
        assert.equal(confirmed.id, m.id);
        assert.equal(confirmed.geography!.origin, 'rumored');
        assert.deepEqual(confirmed.geography!.introduction, m.geography!.introduction);
        assert.ok(confirmed.geography!.confirmation);
        assert.deepEqual(confirmed.hexIds, ['V09']);
        assert.equal(state(f).locations?.length ?? 0, 0);
    }
    finally {
        f.close();
    }
});
test('unsupported map attribution and invented official origins are refused, while truthful self-attribution is accepted', async () => {
    const f = await setup();
    try {
        assert.ok(geographicDisclosureConflict(f.repo, f.id, { text: 'The creek was introduced in my earlier narration.' }));
        await introduce(f);
        const before = records(f)[0];
        for (const reply of [{ text: 'The campaign map confirms the creek east of camp.' }, { text: 'The creek is a printed waterway on the official map.' }, { text: 'The creek is recorded.', knowledge: { memories: [], geographyClaims: [{ feature: 'creek', source: { kind: 'mapped', hex: 'V09', field: 'waterways', value: 'Split Pine creek' } }] } }, { text: description, knowledge: knowledge(proposal(description, { geography: { kind: 'creek', extent: 'encountered', origin: 'mapped' } })) }]) {
            const result = await f.say('Was this creek actually on the map?', async () => reply as any);
            assert.equal(result.status, (reply.knowledge as any)?.memories?.[0]?.geography?.origin ? 'provider_error' : 'planned');
        }
        await f.say('Explain its source accurately.', async () => ({ text: 'The creek was introduced in my description here. It is not confirmed as a printed waterway, and I cannot verify earlier NPC testimony.' }));
        assert.deepEqual(records(f)[0], before);
        assert.equal(state(f).messages.at(-1)!.provider, 'mock');
        assert.equal(geographicDisclosureConflict(f.repo, f.id, { text: 'The map records Dark Forest at V09.', knowledge: { memories: [], geographyClaims: [{ feature: 'Dark Forest', source: { kind: 'mapped', hex: 'V09', field: 'terrain', value: 'Dark Forest' } }] } }), null);
    }
    finally {
        f.close();
    }
});
async function npc(f: Awaited<ReturnType<typeof setup>>, text = 'Alda says, "I know only the old road."') {
    await f.say('Meet Alda.', async () => ({ text, knowledge: { memories: [{ title: 'Alda', summary: text, category: 'NPC', knowledgeKind: 'fact', importance: 4, characterIds: [], npcIds: [], significance: 'discovery', evidence: { source: 'reply', excerpt: text } }] } }));
    return new SqliteMemoryRepository(f.repo).list(f.id).find(m => m.category === 'NPC' && m.title === 'Alda')!;
}
test('unsupported earlier NPC testimony and retrospective AI assertions never become source evidence', async () => {
    const f = await setup();
    try {
        await npc(f);
        await introduce(f);
        const result = await f.say('Did Alda describe the creek?', async () => ({ text: 'Alda previously described the creek and said it marked the henge boundary.' }));
        assert.equal(result.status, 'provider_error');
        assert.match(result.text, /NPC statement/);
        assert.deepEqual(geographicSourceAudit(f.repo, f.id, 'creek', ['V09'])[0].npcDialogue, []);
        assert.equal(state(f).journal.length, 0);
    }
    finally {
        f.close();
    }
});
test('actual source-linked original NPC dialogue supports a rumor without proving map geography or its extra invented details', async () => {
    const f = await setup();
    try {
        const n = await npc(f, 'Alda says: You can follow the Split Pine creek north beyond the trees.'), message = state(f).messages.find(m => m.role === 'gm' && m.text.startsWith('Alda says'))!;
        const claim = { feature: 'Split Pine creek', source: { kind: 'npc', npcId: n.id, messageId: message.id, quote: 'You can follow the Split Pine creek north beyond the trees.' } };
        const text = 'Alda claims you could follow the Split Pine creek north, but its location is unconfirmed.';
        const result = await f.say('Remember the lead.', async () => ({ text, knowledge: { ...knowledge(proposal(text, { knowledgeKind: 'rumor', geography: { kind: 'creek', extent: 'unlocated' } })), geographyClaims: [claim] } }));
        assert.equal(result.status, 'planned');
        const m = records(f)[0];
        assert.equal(m.geography!.testimony!.messageId, message.id);
        assert.equal(m.geography!.origin, 'rumored');
        assert.deepEqual(m.hexIds, []);
        assert.ok(geographicDisclosureConflict(f.repo, f.id, { text: 'Alda previously described the creek as the henge boundary.' }));
        assert.equal(geographicDisclosureConflict(f.repo, f.id, { text: 'Alda previously described the creek to the north.', knowledge: { memories: [], geographyClaims: [claim] } }), null);
    }
    finally {
        f.close();
    }
});
test('bad dialogue IDs, distant locations, rejected narratives, major sites and hidden names cannot persist minor features', async () => {
    const f = await setup();
    try {
        const n = await npc(f);
        const store = new SqliteMemoryRepository(f.repo), lead = store.propose(f.id, { title: 'Hushed stones', summary: 'An unlocated reported site of standing stones.', category: 'Rumor', knowledgeKind: 'rumor', visibility: 'Party Known', importance: 4, storyState: 'active', characterIds: [], npcIds: [], hexIds: [], faction: '', quest: '' }, null)!;
        store.review(f.id, lead.id, lead.revision, 'approve', 'Synthetic unlocated site.');
        for (const reply of [
            { text: 'You investigate the Hushed stones here and mark a return point.', knowledge: knowledge(proposal('You investigate the Hushed stones here and mark a return point.', { title: 'Hushed stones', geography: { kind: 'standing-stones', extent: 'encountered' } })) },
            { text: description, knowledge: { ...knowledge(), geographyClaims: [{ feature: 'creek', source: { kind: 'npc', npcId: n.id, messageId: randomUUID(), quote: 'The creek is beside the henge.' } }] } },
            { text: 'You investigate the Split Pine creek at V05.', knowledge: knowledge(proposal('You investigate the Split Pine creek at V05.')) },
            { text: 'You investigate the Split Pine creek, a major river linked by a new bridge.', knowledge: knowledge(proposal('You investigate the Split Pine creek, a major river linked by a new bridge.')) },
            { text: 'You investigate the Split Pine creek beside Hidden Needle Ruin.', knowledge: knowledge(proposal('You investigate the Split Pine creek beside Hidden Needle Ruin.')) }
        ]) {
            const r = await f.say('Investigate naturally.', async () => reply as any);
            assert.equal(r.status, 'provider_error');
        }
        assert.equal(records(f).length, 0);
        assert.equal(state(f).journal.length, 0);
        assert.equal(state(f).campaign.hex, 'V09');
    }
    finally {
        f.close();
    }
});
test('concurrent ordered requests and transaction failure preserve one feature and leave game state unchanged', async () => {
    const f = await setup();
    try {
        const command = f.command('Examine the local creek.'), send = () => orderedTurn(f.repo, command, f.principal, 'chat', { text: command.text }, () => sharedConverse(f.repo, command, f.principal, f.file, async () => ({ text: description, knowledge: knowledge() })), f.file);
        const results = await Promise.allSettled([send(), send()]);
        assert.ok(results.some(r => r.status === 'fulfilled'));
        assert.equal(records(f).length, 1);
        f.repo.db.exec("CREATE TRIGGER fail_geographic_capture BEFORE INSERT ON phase7_knowledge_captures BEGIN SELECT RAISE(ABORT,'controlled capture failure'); END");
        const text = 'You investigate the Forked Pine clearing here, marking it as a recognizable return point.';
        await f.say('Investigate another minor feature.', async () => ({ text, knowledge: knowledge(proposal(text, { title: 'Forked Pine clearing', geography: { kind: 'clearing', extent: 'encountered' } })) }));
        assert.equal(records(f).length, 1);
        assert.match(state(f).messages.at(-1)!.text, /Forked Pine clearing/);
    }
    finally {
        f.close();
    }
});
test('GM correction keeps original introduction and history while superseding the active account', async () => {
    const f = await setup();
    try {
        const m = await introduce(f), store = new SqliteMemoryRepository(f.repo);
        const { id, campaignId, day, quarter, source, provenance, canonWarnings, status, locked, revision, targetMemoryId, createdAt, updatedAt, ...content } = m;
        const corrected = store.review(f.id, m.id, m.revision, 'edit', 'Table GM corrects local description.', { ...content, summary: 'Split Pine creek is a shallow seasonal channel; the original account overstated its depth.', geography: { ...content.geography!, origin: 'campaign-established', introduction: { ...content.geography!.introduction, messageId: randomUUID(), excerpt: 'Attempted replacement of original history.' } } });
        assert.equal(corrected.id, m.id);
        assert.equal(corrected.geography!.origin, 'gm-created');
        assert.deepEqual(corrected.geography!.introduction, m.geography!.introduction);
        assert.equal(corrected.provenance!.correctedByGM, true);
        assert.equal(geographicContext(f.repo, f.id).known.accounts.find(a => a.id === m.id)!.geography!.classification, 'campaign-established');
        assert.ok(store.history(f.id, m.id).length > 1);
        assert.ok(Buffer.byteLength(JSON.stringify(geographicContext(f.repo, f.id, { query: 'creek forest trail' }))) <= GEOGRAPHY_CONTEXT_BYTES);
    }
    finally {
        f.close();
    }
});
test('a real mapped creek preserves its verified map reference instead of becoming GM-created', async () => {
    const f = await setup();
    try {
        const h = f.store.lookup('V09')!;
        h.waterways = ['Split Pine creek'];
        f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(h), 'V09');
        const ref = { kind: 'mapped', hex: 'V09', field: 'waterways', value: 'Split Pine creek' } as const;
        const result = await f.say('Investigate the mapped creek.', async () => ({ text: description, knowledge: { ...knowledge(), geographyClaims: [{ feature: 'Split Pine creek', source: ref }] } }));
        assert.equal(result.status, 'planned');
        const m = records(f)[0];
        assert.equal(m.geography!.origin, 'mapped');
        assert.throws(() => new SqliteMemoryRepository(f.repo).propose(f.id, { title: 'Dark Forest', summary: 'A forged mapped creek.', category: 'Location', knowledgeKind: 'fact', visibility: 'Party Known', importance: 4, storyState: 'active', characterIds: [], npcIds: [], hexIds: ['V09'], faction: '', quest: '', geography: { kind: 'creek', origin: 'mapped', precision: 'hex', relative: '', introduction: m.geography!.introduction, mapReference: { hex: 'V09', field: 'terrain', value: 'Dark Forest' } } }, null), /actual map reference/);
        assert.deepEqual(m.geography!.mapReference, { hex: 'V09', field: 'waterways', value: 'Split Pine creek' });
        assert.deepEqual(f.store.lookup('V09')!.waterways, ['Split Pine creek']);
        const remote = f.store.lookup('V05')!;
        remote.waterways = ['Remote creek'];
        f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(remote), 'V05');
        const text = 'You investigate the Remote creek here and follow its bank.';
        const bad = await f.say('Inspect the nearby feature.', async () => ({ text, knowledge: { ...knowledge(proposal(text, { title: 'Remote creek' })), geographyClaims: [{ feature: 'Remote creek', source: { kind: 'mapped', hex: 'V05', field: 'waterways', value: 'Remote creek' } }] } }));
        assert.equal(bad.status, 'provider_error');
        assert.equal(records(f).length, 1);
    }
    finally {
        f.close();
    }
});
test('minor-feature identity is scoped by hex and cannot move a previous feature through a reference', async () => {
    const f = await setup();
    try {
        const m = await introduce(f);
        const s = state(f);
        s.campaign.hex = 'V07';
        s.campaign.terrain = 'Dark Forest';
        save(f, s);
        const bad = await f.say('Examine a feature.', async () => ({ text: description, knowledge: knowledge(proposal(description, { geography: { kind: 'creek', extent: 'encountered', referenceId: m.id } })) }));
        assert.equal(bad.status, 'provider_error');
        await introduce(f);
        assert.equal(records(f).length, 2);
        assert.deepEqual(records(f).map(m => m.hexIds[0]).sort(), ['V07', 'V09']);
    }
    finally {
        f.close();
    }
});
