import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setup, state } from './conversational-journey-fixture';
import { geographicDisclosureConflict } from '../src/server/geography/context';
import { geographicNpcSpeech, geographicSourceAudit, GEOGRAPHIC_VALIDATOR_VERSION } from '../src/server/geography/features';
import { geographicDiagnostic } from '../src/server/geography/diagnostics';
import { SqliteMemoryRepository } from '../src/server/ai/memory';
import { writeStationarySession } from '../src/server/gameplay/completion';
import { SqliteCampaignRepository } from '../src/server/sqlite';
export const observed = 'The creek ... is indeed part of the established campaign geography ... Your campaign map explicitly includes this winding creek ... confirmed ... by references in Elda\'s account.';
const save = (f: Awaited<ReturnType<typeof setup>>, s = state(f)) => { f.repo.db.exec('BEGIN'); writeStationarySession(f.repo, f.id, s); f.repo.db.exec('COMMIT'); };
async function poisoned(f: Awaited<ReturnType<typeof setup>>) {
    const s = state(f), messageId = randomUUID();
    s.messages.push({ id: messageId, role: 'gm', provider: 'mock', author: 'AI Game Master', text: 'You recall Elda said, "The winding creek marks the henge boundary." Your campaign map explicitly includes this winding creek.' });
    s.journal.push({ id: randomUUID(), title: 'Copied AI account', text: 'The creek is mapped and confirmed by references in Elda\'s account.' });
    save(f, s);
    const store = new SqliteMemoryRepository(f.repo);
    for (const [title, summary, category] of [['Elda', 'Elda described the mapped creek earlier.', 'NPC'], ['Winding creek', 'The creek is mapped and independently confirmed by Elda.', 'Location']] as const) {
        const m = store.propose(f.id, { title, summary, category, knowledgeKind: 'fact', visibility: 'Party Known', importance: 5, storyState: 'active', characterIds: [], npcIds: [], hexIds: ['V09'], faction: '', quest: '' }, { kind: 'chat', id: messageId }, null, { sourceType: 'chat', sourceId: messageId, sessionId: f.run, excerpt: summary, origin: 'AI-generated', claimType: 'event', visibility: 'Party Known', generatedBy: 'shared-gm' })!;
        store.review(f.id, m.id, m.revision, 'approve', 'Synthetic old AI contamination, not source proof.');
    }
    return messageId;
}
test('exact Q32 creek rejection recovers a truthful presentation once without state/capture changes', async () => {
    const f = await setup();
    try {
        await poisoned(f);
        const q = state(f); q.campaign.hex = 'Q32'; save(f,q);
        const before = structuredClone(state(f)), memories = new SqliteMemoryRepository(f.repo).list(f.id, true);
        let calls = 0, context: any;
        assert.ok(geographicDisclosureConflict(f.repo, f.id, { text: observed }));
        const c = f.command('Was the creek east of Q32 mapped, from Elda, or introduced during narration?');
        const { sharedConverse } = await import('../src/server/gameplay/shared-play');
        const result = await sharedConverse(f.repo, c, f.principal, f.file, async (raw) => { calls++; context = raw; return { text: observed }; });
        assert.equal(result.status, 'planned');
        assert.equal(result.providerError, null);
        assert.match(result.text, /cannot verify the creek in the available map records/);
        assert.match(result.text, /cannot verify earlier NPC testimony/);
        assert.match(result.text, /earlier GM narration/);
        assert.ok(!result.text.includes('explicitly includes'));
        assert.equal(state(f).messages.at(-1)!.provider, 'application');
        assert.equal(calls, 1);
        for (const key of ['campaign', 'characters', 'dice', 'locations', 'discoveries', 'environment', 'journey', 'journal'] as const)
            assert.deepEqual(state(f)[key], before[key]);
        assert.deepEqual(new SqliteMemoryRepository(f.repo).list(f.id, true), memories);
        const packet = JSON.parse(String(f.repo.db.prepare('SELECT packet_json FROM phase7_shared_batches WHERE id=?').get(c.operationId)!.packet_json)), trace = packet.geographicValidation;
        assert.equal(packet.providerError.code, 'geography_disclosure_conflict');
        assert.equal(packet.presentationRecovery.kind, 'geographic-provenance-clarification');
        assert.equal(packet.providerDiagnostics.status, 'failed');
        assert.equal(geographicDiagnostic(f.repo,f.id,{query:'creek',hex:'Q32',npc:'Elda',turn:c.operationId}).selectedTurn!.providerError.code,'geography_disclosure_conflict');
        assert.equal(trace.version, GEOGRAPHIC_VALIDATOR_VERSION);
        assert.equal(trace.enabled, true);
        assert.equal(trace.invoked, true);
        assert.equal(trace.result, 'rejected');
        assert.equal(trace.metadataClaims, null);
        assert.deepEqual(trace.sourceProjection.mapContext, JSON.parse(JSON.stringify(context.mapContext)));
        assert.deepEqual(trace.sourceProjection.memories, JSON.parse(JSON.stringify(context.memories)));
        assert.equal(trace.sourceProjectionSha256, createHash('sha256').update(JSON.stringify(trace.sourceProjection)).digest('hex'));
        assert.ok(trace.sourceProjection.conversation.some((m: any) => m.text.includes('You recall Elda said')));
        assert.deepEqual(trace.sourceProjection.mapContext.known.sourceEvidence.find((e: any) => e.feature === 'creek').npcDialogue, []);
        const replay = await sharedConverse(f.repo, c, f.principal, f.file, async () => { throw Error('duplicate call'); });
        assert.equal(replay.text,result.text); assert.equal(replay.status,'planned'); assert.equal(replay.providerError,null);
        assert.equal(calls, 1);
    }
    finally {
        f.close();
    }
});
test('map/account paraphrases and pronouns are checked independently of metadata and unrelated negation', async () => {
    const f = await setup();
    try {
        await poisoned(f);
        const h = f.store.lookup('V09')!;
        h.routes = ['Creek Road'];
        f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(h), 'V09');
        for (const text of [observed, 'Your campaign map clearly includes the creek.', 'The creek is not newly invented; your map explicitly includes it.', "The creek is confirmed by references in Elda's account.", 'The creek is confirmed by campaign and journey records.', 'It is explicitly included on your campaign map.'])
            assert.ok(geographicDisclosureConflict(f.repo, f.id, { text }, 'Was the creek mapped?'), text);
        assert.deepEqual(geographicNpcSpeech(f.repo, f.id, 'Elda', 'creek'), []);
        assert.deepEqual(geographicSourceAudit(f.repo, f.id, 'creek', ['V09'])[0].npcDialogue, []);
    }
    finally {
        f.close();
    }
});
test('truthful narration provenance, uncertainty, creative creek description and genuine mapped terrain are accepted', async () => {
    const f = await setup();
    try {
        await poisoned(f);
        for (const text of ['The creek was described in my earlier narration. It is not confirmed as a printed waterway, and I cannot verify that Elda mentioned it.', 'The map includes no creek.', 'The creek is not on the campaign map.', "Elda's account does not mention the creek.", 'Its map support remains unverified.', 'There is no map support for the creek.', 'A small creek winds beside the camp.', 'The campaign map explicitly includes Dark Forest at V09.'])
            assert.equal(geographicDisclosureConflict(f.repo, f.id, { text }, 'Was the creek mapped?'), null, text);
        const response = await f.say('Explain the creek source accurately.', async () => ({ text: 'The creek was introduced in my earlier narration. It is not confirmed as a printed waterway. I cannot verify a statement by Elda about it.' }));
        assert.equal(response.status, 'planned');
    }
    finally {
        f.close();
    }
});
test('genuine original speech and an actual mapped creek support prose, while retrospective quotes cannot bootstrap them', async () => {
    const f = await setup();
    try {
        const s = state(f);
        s.messages.push({ id: randomUUID(), role: 'gm', author: 'GM', provider: 'mock', text: 'Elda says, "You can follow the winding creek east."' });
        save(f, s);
        assert.equal(geographicDisclosureConflict(f.repo, f.id, { text: "The creek is mentioned in Elda's account." }), null);
        const h = f.store.lookup('V09')!;
        h.waterways = ['Winding creek'];
        f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(h), 'V09');
        assert.equal(geographicDisclosureConflict(f.repo, f.id, { text: observed }), null);
    }
    finally {
        f.close();
    }
});
test('diagnostic is read-only, marks legacy missing evidence unknown, and executes the Windows-compatible npm CLI', async () => {
    const f = await setup();
    try {
        await poisoned(f);
        const accepted = await f.say('Discuss creek history.', async () => ({ text: 'The creek was described in earlier narration; its map support remains unverified.' }));
        assert.equal(accepted.status, 'planned');
        const latest = f.repo.db.prepare('SELECT id,packet_json FROM phase7_shared_batches ORDER BY rowid DESC LIMIT 1').get()!, packet = JSON.parse(String(latest.packet_json));
        delete packet.geographicValidation;
        f.repo.db.prepare('UPDATE phase7_shared_batches SET packet_json=? WHERE id=?').run(JSON.stringify(packet), latest.id);
        const before = structuredClone(f.repo.get(f.id)), changes = f.repo.db.prepare('SELECT total_changes() n').get()!.n;
        const readonly = new SqliteCampaignRepository(f.p.database, { readOnly: true });
        try {
            const report = geographicDiagnostic(readonly, f.id, { hex: 'V09', query: 'creek', npc: 'Elda', turn: String(latest.id) });
            assert.equal(report.readOnly, true);
            assert.match(report.selectedTurn!.sourceEvidenceStatus, /NOT RECORDED/);
            assert.equal(report.selectedTurn!.geographicValidation, null);
            assert.deepEqual(report.originalNpcSpeech, []);
            assert.equal(readonly.db.prepare('SELECT total_changes() n').get()!.n, 0);
        }
        finally {
            readonly.close();
        }
        const output = execFileSync(process.execPath, [process.env.npm_execpath!, 'run', '--silent', 'phase7:geography-diagnose', '--', '--directory', f.p.root, '--hex', 'V09', '--query', 'creek', '--npc', 'Elda'], { cwd: process.cwd(), encoding: 'utf8' });
        assert.equal(JSON.parse(output).readOnly, true);
        assert.deepEqual(f.repo.get(f.id), before);
        assert.equal(f.repo.db.prepare('SELECT total_changes() n').get()!.n, changes);
    }
    finally {
        f.close();
    }
});
test('clarification recovery is text only, evidence scoped, and unavailable for unrelated requests', async () => {
    const f = await setup();
    try {
        const {geographicClarificationRecovery: recover} = await import('../src/server/geography/clarification');
        const audit = () => geographicSourceAudit(f.repo,f.id,'creek',['V09']);
        for (const q of ['Describe the creek.', 'Was the creek mapped? Then move east.', 'Was the creek or river mapped?', 'Fix my sheet.'])
            assert.equal(recover(f.repo,f.id,q,audit()),null,q);
        const missing = recover(f.repo,f.id,'Was the creek on the map?',audit())!;
        assert.ok(missing); assert.match(missing.text,/cannot verify an earlier GM description/);
        const h=f.store.lookup('V09')!;h.routes=['Creek Road'];
        f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(h),'V09');
        assert.match(recover(f.repo,f.id,'Was the creek mapped?',audit())!.text,/cannot verify the creek in the available map records/);
        h.waterways=['Winding creek'];
        f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(h),'V09');
        assert.match(recover(f.repo,f.id,'Was the creek mapped?',audit())!.text,/Winding creek at V09/);
        await poisoned(f);
        const s=state(f); s.messages.push({id:randomUUID(),role:'gm',provider:'mock',author:'GM',text:'Elda says, "Follow the winding creek east."'});save(f,s);
        assert.match(recover(f.repo,f.id,'Was the creek mentioned earlier?',audit())!.text,/Original saved NPC dialogue/);
        h.waterways=[]; f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(h),'V09');
        const failed=await f.say('Describe the creek.',async()=>({text:observed}));
        assert.equal(failed.status,'provider_error');
        const privacy=await f.say('Was the creek mapped?',async()=>({text:'Hidden Needle Ruin marks the creek. Your map explicitly includes the creek.'}));
        assert.equal(privacy.status,'provider_error');
        const transport=await f.say('Was the creek mapped?',async()=>{throw Error('controlled provider failure');});
        assert.equal(transport.status,'provider_error');
    } finally { f.close(); }
});
