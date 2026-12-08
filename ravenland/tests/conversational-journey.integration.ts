import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { simpleFixture } from './simple-gameplay-fixture';
import { SqliteMapStore } from '../src/server/map/store';
import { mapImage } from '../src/server/map/assets';
import { testRun } from '../src/server/gameplay/test-runs';
import { writeStationarySession } from '../src/server/gameplay/completion';
import { sharedConverse } from '../src/server/gameplay/shared-play';
import { executeRoll } from '../src/server/gameplay/roll-engine';
import { attachedChatRolls } from '../src/server/gameplay/chat-rolls';
import { prepareJourney, journeyContext, journeyMapContext, travelDeclaration } from '../src/server/gameplay/conversational-journey';
import { SqliteCampaignRepository } from '../src/server/sqlite';
import { ImageLibrary } from '../src/server/images/library';
import { orderedTurn } from '../src/server/gameplay/gm-turns';
import { setup, state } from './conversational-journey-fixture';
test('north travel commits actual hex, clock, compact history and terrain image once; restart and old-roll retries preserve it', async () => {
    const f = await setup();
    try {
        const art = await new ImageLibrary(f.repo, f.p.images).upload(f.id, { bytes: await sharp({ create: { width: 10, height: 10, channels: 3, background: '#223344' } }).png().toBuffer(), type: 'image/png', name: 'Dark Forest scenery' }, 'Terrain');
        await f.declare();
        assert.equal(state(f).campaign.hex, 'V09');
        assert.equal(state(f).campaign.quarter, 'Morning');
        const navFaces = [6, 1, 3, 6], watchFaces = [6, 3, 3, 6];
        const nav = f.roll('Survival', f.leader.id, () => navFaces.shift()!), scout = f.roll('Scouting', f.watch.id, () => watchFaces.shift()!), before = structuredClone(state(f));
        let calls = 0;
        const c = f.command(`[Saved roll: ${nav}]\n[Saved roll: ${scout}]`);
        const result = await orderedTurn(f.repo, c, f.principal, 'chat', { text: c.text }, () => sharedConverse(f.repo, c, f.principal, f.file, async (raw: any) => { calls++; assert.equal(raw.mapContext.current.coordinate, 'V07'); assert.equal(raw.mapContext.current.terrain, 'Dark Forest'); assert.equal(raw.clock.quarter, 'Day'); assert.doesNotMatch(JSON.stringify(raw.mapContext), /Hidden Needle/); return { text: 'The party arrives in the recorded Dark Forest at V07, the completed morning trek now giving way to Day.' }; }), f.file);
        assert.doesNotMatch(JSON.stringify(f.store.publicMap(f.id, 'player')), /Hidden Needle/);
        assert.match(JSON.stringify(f.store.publicMap(f.id, 'gm')), /Hidden Needle/);
        assert.equal(result.status, 'planned');
        assert.equal(calls, 1);
        assert.equal(state(f).campaign.hex, 'V07');
        assert.equal(state(f).campaign.quarter, 'Day');
        assert.equal(state(f).calendarState!.elapsedQuarters, 1);
        assert.equal(state(f).journey!.log.filter(l => l.kind === 'travel').length, 1);
        assert.equal(state(f).journal.length, 0);
        assert.equal(state(f).messages.at(-1)!.sceneImageId, art.id);
        assert.deepEqual(state(f).characters, before.characters);
        assert.deepEqual(state(f).dice, before.dice);
        await sharedConverse(f.repo, c, f.principal, f.file, async () => { throw Error('duplicate call'); });
        await f.say(`[Saved roll: ${nav}]`);
        assert.equal(state(f).campaign.hex, 'V07');
        assert.equal(state(f).calendarState!.elapsedQuarters, 1);
        const reopened = new SqliteCampaignRepository(f.p.database, { readOnly: true });
        try {
            assert.equal(reopened.get(f.id)!.session.journey!.log[0].after.hex, 'V07');
            assert.equal((journeyContext(reopened, f.id, f.run) as any).relevantRoutes.length, 1);
        }
        finally {
            reopened.close();
        }
    }
    finally {
        f.close();
    }
});
test('missing, wrong-character, old and unrelated-scene rolls never resolve a declared journey; Push uses final saved results without new effects', async () => {
    const f = await setup();
    try {
        const old = f.roll();
        await f.declare();
        await f.say(`[Saved roll: ${old}]`);
        const wrong = f.roll('Survival', f.watch.id);
        await f.say(`[Saved roll: ${wrong}]`);
        assert.equal(state(f).campaign.hex, 'V09');
        const id = f.roll('Survival', f.leader.id, 3);
        executeRoll(f.repo, { campaignId: f.id, actorId: f.leader.id, runId: f.run, activityId: f.run, operationId: randomUUID(), requestId: null, revision: null, operation: 'push', rollId: id }, f.principal, f.file, () => 6);
        const before = structuredClone(state(f));
        await f.say(`[Saved roll: ${id}]`);
        assert.equal(state(f).campaign.hex, 'V07');
        assert.deepEqual(state(f).characters, before.characters);
        assert.deepEqual(state(f).dice, before.dice);
    }
    finally {
        f.close();
    }
});
test('open terrain permits two entered hexes but needs a distinct navigation check per new hex; no extra distance from successes', async () => {
    const f = await setup('Plains');
    try {
        await f.declare();
        const one = f.roll();
        await f.say(`[Saved roll: ${one}]`);
        assert.equal(state(f).campaign.hex, 'V07');
        assert.equal(state(f).campaign.quarter, 'Morning');
        assert.equal(state(f).journey!.log.length, 1);
        assert.match(state(f).journey!.log[0].summary, /Partial/);
        const two = f.roll();
        await f.say(`[Saved roll: ${one}]\n[Saved roll: ${two}]`);
        assert.equal(state(f).campaign.hex, 'V05');
        assert.equal(state(f).campaign.quarter, 'Day');
        assert.equal(state(f).calendarState!.elapsedQuarters, 1);
        assert.equal(state(f).journey!.log[0].before.hex, 'V09');
    }
    finally {
        f.close();
    }
});
test('direction changes, cancellation and discussion cannot consume stale navigation or move the party', async () => {
    const f = await setup();
    try {
        assert.equal(travelDeclaration('What if we travel north?', state(f)), null);
        await f.say('Tell me about V05.');
        assert.equal(state(f).campaign.hex, 'V09');
        await f.declare();
        const old = f.roll();
        await f.say('We travel south. Grogahx leads the way.');
        await f.say(`[Saved roll: ${old}]`);
        assert.equal(state(f).campaign.hex, 'V09');
        await f.say('Cancel this journey.');
        assert.equal((journeyContext(f.repo, f.id, f.run) as any).intent.status, 'cancelled');
    }
    finally {
        f.close();
    }
});
test('provider failure after commit and narration retry cannot duplicate state; unsupported completion text is visibly rejected', async () => {
    const f = await setup();
    try {
        await f.declare();
        const bad = await f.say('We are still waiting.', async () => ({ text: 'After a full quarter day, the party arrived at V07.' }));
        assert.equal(bad.status, 'provider_error');
        assert.match(bad.text, /uncommitted/);
        assert.equal(state(f).campaign.hex, 'V09');
        const id = f.roll();
        const result = await f.say(`[Saved roll: ${id}]`, async () => { throw Error('controlled unavailable'); });
        assert.equal(result.status, 'provider_error');
        assert.equal(state(f).campaign.hex, 'V07');
        assert.equal(state(f).campaign.quarter, 'Day');
        await f.say('Continue the arrival narration.');
        assert.equal(state(f).calendarState!.elapsedQuarters, 1);
    }
    finally {
        f.close();
    }
});
test('navigation failure follows the D66 movement distinction and records actual interruption once without invented damage', async () => {
    for (const value of [11, 22, 31, 46, 65]) {
        const f = await setup();
        try {
            await f.declare();
            const nav = f.roll('Survival', f.leader.id, 3), before = structuredClone(state(f));
            const c = f.command(`[Saved roll: ${nav}]`);
            f.repo.db.prepare('INSERT INTO phase7_shared_batches VALUES (?,?,?,?,?,?,?,?,?,?)').run(c.operationId, f.id, f.run, null, 'conversation', 'processing', '[]', JSON.stringify({ input: c.text }), '', 0);
            const faces = [Math.floor(value / 10), value % 10];
            prepareJourney(f.repo, c, attachedChatRolls(f.repo, f.id, c.text, f.principal, f.file), f.principal, () => faces.shift()!);
            assert.equal(state(f).campaign.hex, [11, 22, 46].includes(value) ? 'V09' : 'V07');
            assert.equal(state(f).campaign.quarter, 'Day');
            assert.equal(state(f).journal.length, 1);
            assert.deepEqual(state(f).characters, before.characters);
            assert.deepEqual(state(f).dice, before.dice);
            assert.match(state(f).journal[0].text, new RegExp(String(value)));
        }
        finally {
            f.close();
        }
    }
});
test('impassable terrain, water, out-of-bounds and unsupported night travel fail closed without invented coordinates or time', async () => {
    const f = await setup();
    try {
        const update = (terrain: string) => { const h = f.store.lookup('V07')!; h.terrain = terrain; f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(h), 'V07'); };
        for (const t of ['High Mountains', 'Lake', 'Ocean', null]) {
            update(t as any);
            await f.declare();
            assert.equal(state(f).campaign.hex, 'V09');
            assert.equal(state(f).campaign.quarter, 'Morning');
        }
        update('Dark Forest');
        await f.say('We travel east. Grogahx leads the way.');
        assert.equal(state(f).campaign.hex, 'V09');
        const s = state(f);
        s.campaign.quarter = 'Night';
        f.repo.db.exec('BEGIN');
        writeStationarySession(f.repo, f.id, s);
        f.repo.db.exec('COMMIT');
        await f.declare();
        assert.equal(state(f).campaign.quarter, 'Night');
    }
    finally {
        f.close();
    }
});
test('partial cancellation spends only the existing quarter and preserves the route; changed direction cannot reset its distance budget', async () => {
    const f = await setup('Plains');
    try {
        await f.declare();
        const id = f.roll();
        await f.say(`[Saved roll: ${id}]`);
        assert.equal(state(f).campaign.hex, 'V07');
        await f.say('Stop and stay here.');
        assert.equal(state(f).campaign.quarter, 'Day');
        assert.equal(state(f).journey!.log.length, 1);
        assert.equal(state(f).journey!.log[0].after.quarter, 'Day');
        await f.say(`[Saved roll: ${id}]`);
        assert.equal(state(f).calendarState!.elapsedQuarters, 1);
    }
    finally {
        f.close();
    }
});
test('atomic persistence failure rolls back movement, calendar, route and receipt; same prepared receipt cannot execute twice', async () => {
    const f = await setup();
    try {
        await f.declare();
        const nav = f.roll(), c = f.command(`[Saved roll: ${nav}]`), before = structuredClone(state(f));
        f.repo.db.prepare('INSERT INTO phase7_shared_batches VALUES (?,?,?,?,?,?,?,?,?,?)').run(c.operationId, f.id, f.run, null, 'conversation', 'processing', '[]', JSON.stringify({ input: c.text }), '', 0);
        f.repo.db.exec("CREATE TEMP TRIGGER fail_travel BEFORE UPDATE ON campaigns BEGIN SELECT RAISE(ABORT,'controlled write failure'); END");
        const execute = () => prepareJourney(f.repo, c, attachedChatRolls(f.repo, f.id, c.text, f.principal, f.file), f.principal);
        assert.throws(execute, /controlled write/);
        assert.deepEqual(state(f), before);
        assert.equal(JSON.parse(String(f.repo.db.prepare('SELECT packet_json FROM phase7_shared_batches WHERE id=?').get(c.operationId)!.packet_json)).journey, undefined);
        f.repo.db.exec('DROP TRIGGER fail_travel');
        execute();
        execute();
        assert.equal(state(f).campaign.hex, 'V07');
        assert.equal(state(f).calendarState!.elapsedQuarters, 1);
        assert.equal(state(f).journey!.log.length, 1);
    }
    finally {
        f.close();
    }
});
test('known authored descriptions reach bounded geography context while hidden printed names stay absent; visited hexes waive navigation', async () => {
    const f = await setup();
    try {
        const s = state(f);
        s.locations = [{ id: randomUUID(), name: 'Known stone ford', hex: 'V07', type: 'Other', status: 'Visited', notes: 'A broad shallow ford beneath mossy stones.', discoveredOn: s.campaign.date, quarter: 'Morning', updatedAt: new Date().toISOString() }];
        f.repo.db.exec('BEGIN');
        writeStationarySession(f.repo, f.id, s);
        f.repo.db.exec('COMMIT');
        const context = journeyMapContext(f.repo, f.id);
        assert.equal(context.current!.coordinate, 'V09');
        assert.equal(context.adjacent[0].direction, 'North');
        assert.match(context.adjacent[0].description, /broad shallow ford/);
        assert.doesNotMatch(JSON.stringify(context), /Hidden Needle/);
        await f.declare();
        assert.equal(state(f).campaign.hex, 'V07');
        assert.equal(state(f).campaign.location, 'Known stone ford');
        assert.equal(state(f).campaign.quarter, 'Day');
    }
    finally {
        f.close();
    }
});
test('a failed watch result does not turn successful navigation into failed travel, and used navigation cannot be pushed after commit', async () => {
    const f = await setup();
    try {
        await f.declare();
        const nav = f.roll('Survival', f.leader.id, 6), watch = f.roll('Scouting', f.watch.id, 3);
        await f.say(`[Saved roll: ${nav}]\n[Saved roll: ${watch}]`);
        assert.equal(state(f).campaign.hex, 'V07');
        assert.equal((journeyContext(f.repo, f.id, f.run) as any).intent.watchRollId, watch);
        assert.throws(() => executeRoll(f.repo, { campaignId: f.id, actorId: f.leader.id, runId: f.run, activityId: f.run, operationId: randomUUID(), requestId: null, revision: null, operation: 'push', rollId: nav }, f.principal, f.file, () => 6), /already resolved a journey/);
    }
    finally {
        f.close();
    }
});
test('simultaneous browser submissions cannot spend or move twice; queued stale scenes fail without applying old checks', async () => {
    const f = await setup();
    try {
        await f.declare();
        const nav = f.roll();
        const a = f.command(`[Saved roll: ${nav}]`), b = f.command(`[Saved roll: ${nav}]`);
        const send = (c: typeof a) => orderedTurn(f.repo, c, f.principal, 'chat', { text: c.text }, () => sharedConverse(f.repo, c, f.principal, f.file, async () => { await new Promise(r => setTimeout(r, 15)); return { text: 'The recorded trek is complete.' }; }), f.file);
        const results = await Promise.allSettled([send(a), send(b)]);
        assert.ok(results.some(r => r.status === 'fulfilled'));
        assert.equal(state(f).campaign.hex, 'V07');
        assert.equal(state(f).calendarState!.elapsedQuarters, 1);
        assert.equal(state(f).journey!.log.length, 1);
    }
    finally {
        f.close();
    }
});
test('activity changes invalidate the waiting leg and actual route boundaries reject off-map directions without state changes', async () => {
    const f = await setup();
    try {
        await f.declare();
        const nav = f.roll();
        await f.say('Rose forages instead.');
        await f.say(`[Saved roll: ${nav}]`);
        assert.equal(state(f).campaign.hex, 'V09');
        assert.equal(state(f).campaign.quarter, 'Morning');
        await f.say('We travel south. Grogahx leads the way.');
        assert.equal(state(f).campaign.hex, 'V09');
        assert.match((journeyContext(f.repo, f.id, f.run) as any).intent.reason, /adjacent/);
    }
    finally {
        f.close();
    }
});
test('a changed route terrain cannot bypass validation using an older declaration or consume its fresh roll', async () => {
    const f = await setup();
    try {
        await f.declare();
        const nav = f.roll();
        const target = f.store.lookup('V07')!;
        target.terrain = 'High Mountains';
        f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(target), 'V07');
        await f.say(`[Saved roll: ${nav}]`);
        assert.equal(state(f).campaign.hex, 'V09');
        assert.equal(state(f).campaign.quarter, 'Morning');
        assert.match((journeyContext(f.repo, f.id, f.run) as any).intent.reason, /geography changed/);
        const before = structuredClone(state(f));
        await assert.rejects(() => sharedConverse(f.repo, f.command('We travel north.'), { playerId: 'stranger', grants: [] }, f.file, async () => ({ text: 'Unauthorized.' })), /authoriz/);
        assert.deepEqual(state(f), before);
    }
    finally {
        f.close();
    }
});
