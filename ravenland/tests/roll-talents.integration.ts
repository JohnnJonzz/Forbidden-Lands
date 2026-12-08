import {orderedTurn} from '../src/server/gameplay/gm-turns';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, state } from './conversational-journey-fixture';
import { talentOptions, applyTalent } from '../src/server/gameplay/roll-talents';
import { writeStationarySession } from '../src/server/gameplay/completion';
import { executeRoll } from '../src/server/gameplay/roll-engine';
import { effectiveRoll } from '../src/lib/dice/talent';
import { chatRoll } from '../src/server/gameplay/chat-rolls';
import { SqliteCampaignRepository } from '../src/server/sqlite';
import { visualEntities } from '../src/server/gameplay/living-visuals';
import { journeyNarrationConflict } from '../src/server/gameplay/journey-narration-guard';
async function fixture(ability = 'Path of the Forest', rank = '1', profession = 'Hunter', kin = 'Orc', wp = '4') {
    const f = await setup('Plains');
    const s = state(f), ch = s.characters.find(c => c.id === f.leader.id)!;
    ch.profession = profession;
    ch.kin = kin;
    ch.sheet = { ...ch.sheet, profession, kin, willpower: wp, talents: [{ name: ability, rank, type: ability === 'Nocturnal' ? 'K' : 'P' }] };
    f.repo.db.exec('BEGIN');
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec('COMMIT');
    const key = (rollId: string) => ({ campaignId: f.id, actorId: f.leader.id, rollId });
    const options = (id: string) => talentOptions(f.repo, key(id), f.principal, f.file);
    const apply = (id: string, choice: string, operationId = randomUUID(), revision = state(f).dice!.find(d => d.id === id)!.phase7!.revision) => applyTalent(f.repo, { ...key(id), choice, operationId, revision }, f.principal, f.file);
    const request = (skill: string, context: unknown) => f.say('Resolve the established action.', async () => ({ text: 'The action is uncertain; make the requested check.', rolls: [{ characterId: f.leader.id, skill, talentContext: context }] }));
    return { ...f, key, options, apply, request };
}
test('pushed failed navigation accepts owned Hunter talent, spends once, preserves dice and resolves the existing partial quarter exactly once', async () => {
    const f = await fixture();
    try {
        await f.declare();
        const first = f.roll();
        await f.say(`[Saved roll: ${first}]`);
        assert.equal(state(f).campaign.hex, 'V07');
        assert.equal(state(f).campaign.quarter, 'Morning');
        const faces = [1, 3, 3, 3];
        const id = f.roll('Survival', f.leader.id, () => faces.shift()!);
        executeRoll(f.repo, { campaignId: f.id, actorId: f.leader.id, runId: f.run, activityId: f.run, requestId: null, revision: null, operationId: randomUUID(), operation: 'push', rollId: id }, f.principal, f.file, () => 2);
        const before = structuredClone(state(f)), card = before.dice!.find(d => d.id === id)!;
        assert.equal(card.result.successes, 0);
        assert.equal(card.result.pushed, true);
        assert.ok(f.options(id).options.some(o => o.id === 'forest-navigation:1'));
        const operation = randomUUID(), revision = card.phase7!.revision;
        f.apply(id, 'forest-navigation:1', operation, revision);
        f.apply(id, 'forest-navigation:1', operation, revision);
        f.apply(id, 'forest-navigation:1');
        const updated = state(f), saved = updated.dice!.find(d => d.id === id)!;
        assert.deepEqual(saved.original, card.original);
        assert.deepEqual(saved.result, card.result);
        assert.equal(updated.characters.find(c => c.id === f.leader.id)!.sheet!.willpower, String(Number(before.characters.find(c => c.id === f.leader.id)!.sheet!.willpower) - 1));
        assert.equal(effectiveRoll(saved).success, true);
        assert.equal(saved.result.attributeDamage, 1);
        assert.equal(saved.result.willpower, 1);
        const expectedCharacters = structuredClone(before.characters);
        expectedCharacters.find(c => c.id === f.leader.id)!.sheet!.willpower = String(Number(before.characters.find(c => c.id === f.leader.id)!.sheet!.willpower) - 1);
        assert.deepEqual(updated.characters, expectedCharacters);
        assert.match(chatRoll(f.repo, f.id, f.leader.id, id, f.principal, f.file).summary, /1 WP already spent/);
        await f.say('I have applied the talent.', async (c: any) => { assert.equal(c.journeyAuthority.verifiedResultWaitingForAttachment.rollId, id); return { text: 'Attach that existing updated saved result; no new roll is needed.' }; });
        assert.equal(state(f).campaign.hex, 'V07');
        await f.say(`[Saved roll: ${id}]`, async (c: any) => { assert.equal(c.attachedRolls[0].effective.success, true); assert.equal(c.attachedRolls[0].result.successes, 0); assert.equal(c.journeyAuthority.currentHex, 'V05'); return { text: 'You reach V05 after the recorded navigation succeeds.' }; });
        assert.equal(state(f).campaign.hex, 'V05');
        assert.equal(state(f).campaign.quarter, 'Day');
        assert.equal(state(f).journey!.log.length, 1);
        await f.say(`[Saved roll: ${id}]`);
        assert.equal(state(f).calendarState!.elapsedQuarters, 1);
        assert.throws(() => f.apply(id, 'forest-navigation:1'), /consumed/);
        const db = new SqliteCampaignRepository(f.p.database, { readOnly: true });
        try {
            assert.equal(db.get(f.id)!.session.dice!.find(d => d.id === id)!.talentEffects!.length, 1);
        }
        finally {
            db.close();
        }
    }
    finally {
        f.close();
    }
});
test('Forest Forage, Hunt and cold rank-two contexts use verified original evidence and preserve failed dice', async () => {
    for (const activity of ['Forage', 'Hunt', 'Cold'] as const) {
        const f = await fixture('Path of the Forest', activity === 'Cold' ? '2' : '1');
        try {
            await f.request(activity === 'Cold' ? 'Endurance' : 'Survival', { kind: 'activity', activity });
            const id = f.roll(activity === 'Cold' ? 'Endurance' : 'Survival', f.leader.id, 3), card = structuredClone(state(f).dice!.find(d => d.id === id)!);
            const choice = activity === 'Cold' ? 'forest-cold:1' : activity === 'Hunt' ? 'forest-hunt:1' : 'forest-forage:1';
            assert.ok(f.options(id).options.some(o => o.id === choice));
            f.apply(id, choice);
            assert.deepEqual(state(f).dice!.find(d => d.id === id)!.result, card.result);
        }
        finally {
            f.close();
        }
    }
});
test('Words rank two needs a real public NPC and established belief request, never generic Manipulation', async () => {
    const f = await fixture('Path of Words', '2', 'Peddler');
    try {
        const intro = 'Elda is a human healer waiting beside the gate.';
        await f.say('Meet Elda.', async () => ({ text: intro, knowledge: { memories: [{ title: 'Elda', summary: intro, category: 'NPC', knowledgeKind: 'fact', importance: 4, characterIds: [], npcIds: [], significance: 'discovery', evidence: { source: 'reply', excerpt: intro } }] } }));
        const npc = visualEntities(f.repo, f.id).find(e => e.name === 'Elda')!;
        const unrelated = f.roll('Manipulation', f.leader.id, 3);
        assert.equal(f.options(unrelated).options.length, 0);
        await f.request('Manipulation', { kind: 'convince', npcId: npc.id, statement: 'The northern trail is unsafe.' });
        const id = f.roll('Manipulation', f.leader.id, 3);
        assert.ok(f.options(id).options.some(o => o.id === 'words:1'));
        f.apply(id, 'words:1');
        assert.equal(effectiveRoll(state(f).dice!.find(d => d.id === id)!).success, true);
    }
    finally {
        f.close();
    }
});
test('Treasure reads actual original item rarity and single D6 availability, spends 1/2 WP and grants no inventory', async () => {
    for (const [item, cost] of [['Ink and Quill', 1], ['Harp', 2]] as const) {
        const f = await fixture('Path of Treasure', '2', 'Peddler');
        try {
            const s = state(f), locationId = randomUUID();
            s.locations = [{ id: locationId, name: 'Test village', type: 'Village', hex: s.campaign.hex, status: 'Visited', notes: '', discoveredOn: s.campaign.date, quarter: 'Morning', updatedAt: new Date().toISOString() }];
            f.repo.db.exec('BEGIN');
            writeStationarySession(f.repo, f.id, s);
            f.repo.db.exec('COMMIT');
            await f.request('Supply', { kind: 'supply', locationId, item });
            const id = executeRoll(f.repo, { campaignId: f.id, actorId: f.leader.id, runId: f.run, activityId: f.run, operationId: randomUUID(), requestId: null, revision: null, operation: 'roll', expression: { kind: 'dice', expression: 'D6' } }, f.principal, f.file, () => 1).rollId!;
            const before = structuredClone(state(f));
            assert.ok(f.options(id).options.some(o => o.id === 'treasure:' + cost), JSON.stringify(f.options(id)));
            f.apply(id, 'treasure:' + cost);
            assert.deepEqual(state(f).characters.find(c => c.id === f.leader.id)!.sheet!.gear, before.characters.find(c => c.id === f.leader.id)!.sheet!.gear);
            assert.equal(state(f).characters.find(c => c.id === f.leader.id)!.sheet!.willpower, String(4 - cost));
        }
        finally {
            f.close();
        }
    }
});
test('Nocturnal adds the chosen successes separately in dark/dim contexts and is absent in bright lighting', async () => {
    for (const lighting of ['Dark', 'Dim', 'Bright'] as const) {
        const f = await fixture('Nocturnal', '1', 'Rogue', 'Goblin');
        try {
            await f.request('Stealth', { kind: 'stealth', lighting });
            const id = f.roll('Sneak', f.leader.id, 3);
            if (lighting === 'Bright') {
                assert.equal(f.options(id).options.length, 0);
                continue;
            }
            assert.ok(f.options(id).options.some(o => o.id === 'nocturnal:2'));
            const card = structuredClone(state(f).dice!.find(d => d.id === id)!);
            f.apply(id, 'nocturnal:2');
            const current = state(f).dice!.find(d => d.id === id)!;
            assert.deepEqual(current.result, card.result);
            assert.equal(effectiveRoll(current).addedSuccesses, 2);
            assert.equal(effectiveRoll(current).rolledSuccesses, 0);
            assert.equal(state(f).characters.find(c => c.id === f.leader.id)!.sheet!.willpower, '2');
        }
        finally {
            f.close();
        }
    }
});
test('missing talent, wrong profession/rank/skill, insufficient WP, stale revision, unauthorized ownership and consumed rolls reject without expenditure', async () => {
    for (const config of [{ name: 'Pathfinder', rank: '1', profession: 'Hunter', wp: '4' }, { name: 'Path of the Forest', rank: '1', profession: 'Druid', wp: '4' }, { name: 'Path of the Forest', rank: '1', profession: 'Hunter', wp: '0' }]) {
        const f = await fixture(config.name, config.rank, config.profession, 'Orc', config.wp);
        try {
            await f.declare();
            const id = f.roll('Survival', f.leader.id, 3), before = structuredClone(state(f));
            assert.throws(() => f.apply(id, 'forest-navigation:1'), /not eligible|Requires|Insufficient/);
            assert.deepEqual(state(f), before);
            assert.throws(() => talentOptions(f.repo, f.key(id), { playerId: 'stranger', grants: [] }, f.file), /authoriz/);
        }
        finally {
            f.close();
        }
    }
    const f = await fixture();
    try {
        await f.request('Endurance', { kind: 'activity', activity: 'Cold' });
        const id = f.roll('Endurance', f.leader.id, 3);
        assert.equal(f.options(id).options.length, 0);
        await f.declare();
        const nav = f.roll('Survival', f.leader.id, 3);
        assert.throws(() => f.apply(nav, 'forest-navigation:1', randomUUID(), 999), /revision/);
    }
    finally {
        f.close();
    }
});
test('an atomic WP write failure records no effect and concurrent independent application requests spend only once', async () => {
    const f = await fixture();
    try {
        await f.declare();
        const id = f.roll('Survival', f.leader.id, 3), before = structuredClone(state(f));
        f.repo.db.exec("CREATE TEMP TRIGGER fail_talent BEFORE UPDATE ON campaigns BEGIN SELECT RAISE(ABORT,'controlled WP failure'); END");
        assert.throws(() => f.apply(id, 'forest-navigation:1'), /controlled WP/);
        assert.deepEqual(state(f), before);
        f.repo.db.exec('DROP TRIGGER fail_talent');
        const turn=f.command('I ask the GM about the scene.');await orderedTurn(f.repo,turn,f.principal,'chat',{text:turn.text},async()=>{assert.throws(()=>f.apply(id,'forest-navigation:1'),/Wait for the current GM/);return {text:'No talent was applied during this response.'};},f.file);
        await Promise.all([Promise.resolve().then(() => f.apply(id, 'forest-navigation:1')), Promise.resolve().then(() => f.apply(id, 'forest-navigation:1'))]);
        assert.equal(state(f).characters.find(c => c.id === f.leader.id)!.sheet!.willpower, '3');
        assert.equal(state(f).dice!.find(d => d.id === id)!.talentEffects!.length, 1);
    }
    finally {
        f.close();
    }
});
test('arrival validation uses actual hex even with partial/previous receipts, permits approaches and normal dialogue, and rejects typed talent claims', () => {
    const c = { journeyAuthority: { currentHex: 'Q34', pendingTarget: 'Q32', status: 'waiting' }, attachedRolls: [{ result: { successes: 0 } }] };
    for (const text of ['You reach Q32.', 'The group arrives at Q32.', 'The party has entered Q32.', 'You are now in Q32.', 'After a full quarter day the party continues.'])
        assert.ok(journeyNarrationConflict(text, c), text);
    assert.equal(journeyNarrationConflict('You approach Q32, still at Q34. The way remains uncertain.', c), null);
    assert.equal(journeyNarrationConflict('Elda remembers the old bridge.', c), null);
    assert.equal(journeyNarrationConflict('Elda arrived at Q32 long ago.', c), null);
    assert.equal(journeyNarrationConflict('The northern trail reaches Q32.', c), null);
    assert.equal(journeyNarrationConflict('We arrived at Q32 years ago.', c), null);
    assert.equal(journeyNarrationConflict('You could reach Q32 if navigation succeeds.', c), null);
    assert.ok(journeyNarrationConflict('Path of the Forest guarantees success.', c));
    assert.equal(journeyNarrationConflict('You reach Q34.', c), null);
    assert.ok(journeyNarrationConflict('After a full quarter day, you reach Q34.',c));
    assert.ok(journeyNarrationConflict('After a full quarter day, the forest is quiet.',c));
});
test('typed talent claims do not create an effect, spend WP or replace a failed navigation mishap', async () => {
    const f = await fixture();
    try {
        await f.declare();
        const id = f.roll('Survival', f.leader.id, 3), before = structuredClone(state(f)), c = f.command(`[Saved roll: ${id}] I spend 1 WP for Path of the Forest; this is an automatic success.`);
        f.repo.db.prepare('INSERT INTO phase7_shared_batches VALUES (?,?,?,?,?,?,?,?,?,?)').run(c.operationId, f.id, f.run, null, 'conversation', 'processing', '[]', JSON.stringify({ input: c.text }), '', 0);
        const { attachedChatRolls } = await import('../src/server/gameplay/chat-rolls'), { prepareJourney } = await import('../src/server/gameplay/conversational-journey');
        const faces = [2, 2];
        prepareJourney(f.repo, c, attachedChatRolls(f.repo, f.id, c.text, f.principal, f.file), f.principal, () => faces.shift()!);
        assert.equal(state(f).campaign.hex, 'V09');
        assert.equal(state(f).campaign.quarter, 'Day');
        assert.deepEqual(state(f).characters, before.characters);
        assert.equal(state(f).dice!.find(d => d.id === id)!.talentEffects, undefined);
        assert.match(state(f).journal[0].text, /Lost/);
    }
    finally {
        f.close();
    }
});
test('secondary deferred abilities and arbitrary force-success payloads never become an unverified automatic success', async () => {
    for (const ability of ['True Grit', 'Pride', 'Path of the Plains']) {
        const f = await fixture(ability, '2', 'Rider', 'Dwarf');
        try {
            const id = f.roll('Survival', f.leader.id, 3), before = structuredClone(state(f));
            assert.equal(f.options(id).options.length, 0);
            assert.throws(() => f.apply(id, ability + ':1'), /not eligible/);
            assert.throws(() => applyTalent(f.repo, { ...f.key(id), operationId: randomUUID(), revision: 1, choice: 'forest-navigation:1', forceSuccess: true }, f.principal, f.file));
            assert.deepEqual(state(f), before);
        }
        finally {
            f.close();
        }
    }
});
