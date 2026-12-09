import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { setup, state } from './conversational-journey-fixture';
import { geographicContext, geographicGMContext, geographicPrivacy, redactGeographicContext, geographicDisclosureConflict, GEOGRAPHY_CONTEXT_BYTES } from '../src/server/geography/context';
import { SqliteMemoryRepository } from '../src/server/ai/memory';
import { SqliteCampaignRepository } from '../src/server/sqlite';
import { writeStationarySession } from '../src/server/gameplay/completion';
import { ImageLibrary } from '../src/server/images/library';
import { manualWeather } from '../src/server/transitions/weather';
import { visualContext } from '../src/server/gameplay/living-visuals';
import { journeyContext, journeyAuthority } from '../src/server/gameplay/conversational-journey';
import type { GeoHex } from '../src/lib/map/types';
type Fixture = Awaited<ReturnType<typeof setup>>;
function save(f: Fixture, s = state(f)) { f.repo.db.exec('BEGIN'); writeStationarySession(f.repo, f.id, s); f.repo.db.exec('COMMIT'); }
function memory(f: Fixture, title: string, summary: string, hexIds: string[], category = 'Location', visibility = 'Party Known', knowledgeKind = 'fact') {
    const store = new SqliteMemoryRepository(f.repo), m = store.propose(f.id, { title, summary, hexIds, category, visibility, knowledgeKind, importance: 4, storyState: 'active', characterIds: [], npcIds: [], faction: '', quest: '' }, null)!;
    store.review(f.id, m.id, m.revision, 'approve', 'Synthetic geographic fixture');
    return store.get(f.id, m.id, true)!;
}
function map(f: Fixture) {
    const h = (coordinate: string, column: number, row: number, terrain: string, routes: string[] = [], waterways: string[] = [], printedFeatures: string[] = []): GeoHex => ({ coordinate, column, row, terrain, region: 'Synthetic region', routes, waterways, printedFeatures });
    f.store.import({ source: { name: 'Synthetic staggered graph', checksum: 'geography-test' }, hexes: [
            h('Q32', 16, 16, 'Forest', ['Old Road']), h('Q30', 16, 15, 'Hills'), h('Q34', 16, 17, 'Plains'),
            h('P31', 15, 15, 'Lake', [], ['Lake Alder']), h('P33', 15, 16, 'Marshlands'), h('R31', 17, 15, 'Mountains'), h('R33', 17, 16, 'Dark Forest', [], ['Alder River'], ['Veiled Crypt']),
            h('Q36', 16, 18, 'Plains'), h('Q38', 16, 19, 'Plains'), h('Q40', 16, 20, 'Plains'), h('R35', 17, 17, 'Forest')
        ],
        edges: [...['Q30', 'Q34', 'P31', 'P33', 'R31', 'R33'].flatMap(x => [['Q32', x], [x, 'Q32']] as [
                string,
                string
            ][]), ['Q34', 'Q36'], ['Q36', 'Q34'], ['Q36', 'Q38'], ['Q38', 'Q40']] }, true);
    const s = state(f);
    s.campaign.hex = 'Q32';
    s.campaign.terrain = 'Forest';
    save(f, s);
}
function site(f: Fixture, name: string, hex: string, status: 'Rumored' | 'Discovered' | 'Visited') {
    const s = state(f);
    s.locations = [...(s.locations ?? []), { id: randomUUID(), name, hex, type: 'Ruins', status, notes: 'Recorded synthetic landmark.', discoveredOn: s.campaign.date, quarter: s.campaign.quarter, updatedAt: new Date().toISOString() }];
    save(f, s);
}
test('stored edges govern staggered directions and radius, terrain, routes, water and shorelines', async () => {
    const f = await setup();
    try {
        map(f);
        const c = geographicContext(f.repo, f.id, { radius: 2 });
        assert.equal(c.current!.coordinate, 'Q32');
        assert.equal(c.current!.terrain, 'Forest');
        assert.deepEqual(c.adjacent.map(h => [h.coordinate, h.direction]), [['P31', 'Northwest'], ['P33', 'Southwest'], ['Q30', 'North'], ['Q34', 'South'], ['R31', 'Northeast'], ['R33', 'Southeast']]);
        assert.deepEqual(c.nearby.map(h => h.coordinate), ['Q36']);
        assert.equal(c.nearby[0].distance, 2);
        assert.deepEqual(c.nearby[0].path, ['Q34', 'Q36']);
        assert.ok(!JSON.stringify(c).includes('R35'));
        assert.deepEqual(c.current!.routes, ['Old Road']);
        assert.deepEqual(c.adjacent.find(h => h.coordinate === 'R33')!.waterways, ['Alder River']);
        assert.ok(c.shorelines.some(s => s.landHex === 'Q32' && s.waterHex === 'P31'));
        assert.match(c.adjacent.find(h => h.coordinate === 'P31')!.constraints.join(), /water/);
        assert.equal(geographicContext(f.repo, f.id, { radius: 1 }).nearby.length, 0);
        assert.deepEqual(geographicContext(f.repo, f.id, { radius: 3 }).nearby.map(h => h.coordinate), ['Q36', 'Q38']);
        assert.throws(() => geographicContext(f.repo, f.id, { radius: 4 }), /radius/);
        const unknown = f.store.lookup('Q32')!;
        unknown.terrain = null;
        f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(unknown), 'Q32');
        assert.ok(!geographicContext(f.repo, f.id).shorelines.some(s => s.landHex === 'Q32'));
        const odd = state(f);
        odd.campaign.hex = 'R33';
        save(f, odd);
        assert.equal(geographicContext(f.repo, f.id).adjacent.find(h => h.coordinate === 'Q32')!.direction, 'Northwest');
    }
    finally {
        f.close();
    }
});
test('known and rumored sites, unlocated leads and NPC associations remain distinct from private sites and visits', async () => {
    const f = await setup();
    try {
        map(f);
        site(f, 'Known Cairn', 'Q30', 'Visited');
        site(f, 'Rumored Hall', 'Q34', 'Rumored');
        memory(f, 'Unlocated Henge', 'An elder claims a henge lies somewhere north.', [], 'Rumor', 'Party Known', 'rumor');
        memory(f, 'Alda', 'Alda previously lived at Known Cairn.', ['Q30'], 'NPC');
        memory(f, 'Veiled Crypt', 'A concealed entrance and secret keeper.', ['R33'], 'Location', 'GM Only', 'secret');
        for (let i = 0; i < 10; i++)
            memory(f, 'Unrelated account ' + i, 'An uncertain distant account.', [], 'Rumor', 'Party Known', 'rumor');
        const c = geographicContext(f.repo, f.id, { query: 'Recall the Unlocated Henge lead.' });
        assert.equal(c.known.locations.find(l => l.name === 'Rumored Hall')!.knowledgeKind, 'rumor');
        assert.ok(c.adjacent.find(h => h.coordinate === 'Q30')!.visited);
        const lead = c.known.accounts.find(a => a.title === 'Unlocated Henge')!;
        assert.deepEqual(lead.hexes, []);
        assert.equal(lead.knowledgeKind, 'rumor');
        assert.match(c.known.npcAssociations[0].policy, /not proof/);
        assert.doesNotMatch(JSON.stringify(c), /Veiled Crypt|secret keeper/);
        assert.match(JSON.stringify(geographicGMContext(f.repo, f.id, f.principal)), /Veiled Crypt/);
        assert.throws(() => geographicGMContext(f.repo, f.id, { playerId: 'reader', grants: [{ campaignId: f.id, characterIds: [f.actor] }] }), /Table GM/);
        assert.throws(() => geographicGMContext(f.repo, f.id, { ...f.principal, grants: [] }), /Table GM/);
        assert.doesNotMatch(JSON.stringify(f.store.publicMap(f.id, 'player')), /Veiled Crypt/);
    }
    finally {
        f.close();
    }
});
test('snapshot is deterministic, read-only, restart stable and uses stored weather and unified calendar', async () => {
    const f = await setup();
    try {
        map(f);
        const s = state(f);
        s.campaign.weather = 'Heavy rain and cold wind';
        s.discoveries = [{ coordinate: 'Q30', title: 'Engraved stone', text: 'A recorded public trail marker.' }];
        save(f, s);
        const before = structuredClone(f.repo.get(f.id)), changes = f.repo.db.prepare('SELECT total_changes() AS n').get()!.n;
        const a = geographicContext(f.repo, f.id);
        assert.deepEqual(a, geographicContext(f.repo, f.id));
        assert.equal(a.weather.description, 'Heavy rain and cold wind');
        assert.equal(a.season, 'Spring');
        assert.equal(a.known.discoveries[0].title, 'Engraved stone');
        assert.equal(f.repo.db.prepare('SELECT total_changes() AS n').get()!.n, changes);
        assert.deepEqual(f.repo.get(f.id), before);
        const reopen = new SqliteCampaignRepository(f.p.database, { readOnly: true });
        try {
            assert.deepEqual(geographicContext(reopen, f.id), a);
            const weatherState = state(f);
            manualWeather(weatherState, 'synthetic-weather', 'trusted-local', 'Dense fog', { wind: 'Still', effects: ['Reduced visibility'] });
            save(f, weatherState);
            const withWeather = geographicContext(f.repo, f.id), beforeWeather = structuredClone(state(f));
            assert.equal(withWeather.weather.id, 'synthetic-weather');
            assert.equal(withWeather.weather.wind, 'Still');
            assert.deepEqual(withWeather.weather.effects, ['Reduced visibility']);
            assert.equal(withWeather.weather.provenance, 'table_gm_manual');
            assert.deepEqual(state(f), beforeWeather);
        }
        finally {
            reopen.close();
        }
    }
    finally {
        f.close();
    }
});
test('pending target stays separate; movement refreshes geography and retains actual route history', async () => {
    const f = await setup('Plains');
    try {
        await f.declare();
        assert.equal(geographicContext(f.repo, f.id).current!.coordinate, 'V09');
        assert.equal(journeyAuthority(f.repo, f.id, f.run).pendingTarget, 'V07');
        await f.say(`[Saved roll: ${f.roll()}]`);
        const after = geographicContext(f.repo, f.id);
        assert.equal(after.current!.coordinate, 'V07');
        assert.equal(state(f).campaign.quarter, 'Morning');
        assert.equal(after.known.routes[0].from, 'V09');
        assert.equal(after.known.routes[0].to, 'V07');
        assert.ok(after.adjacent.find(h => h.coordinate === 'V09')!.visited);
        await f.say(`[Saved roll: ${f.roll()}]`);
        assert.equal(geographicContext(f.repo, f.id).current!.coordinate, 'V05');
        assert.equal(state(f).campaign.quarter, 'Day');
    }
    finally {
        f.close();
    }
});
test('private cross-linked context is removed while actual player input is preserved', async () => {
    const f = await setup();
    try {
        map(f);
        const secret = memory(f, 'Veiled Crypt', 'PRIVATE synthetic entrance.', ['R33'], 'Location', 'GM Only', 'secret');
        const input = 'Do you know Veiled Crypt?';
        const safe = redactGeographicContext(f.repo, f.id, { input, privateNPCContext: [{ id: secret.id, title: secret.title }, { id: 'npc', summary: 'Lives in Veiled Crypt' }], references: [{ title: 'book', text: 'The Veiled Crypt has a secret entrance.' }], conversation: [{ role: 'player', text: input }] }) as any;
        assert.equal(safe.input, input);
        assert.equal(safe.conversation[0].text, input);
        assert.equal(safe.privateNPCContext.length, 1);
        assert.doesNotMatch(JSON.stringify(safe.references), /Veiled Crypt/);
        assert.ok(geographicPrivacy(f.repo, f.id).blocked.includes('veiled crypt'));
        const established = state(f);
        established.campaign.location = 'Veiled Crypt';
        save(f, established);
        assert.ok(!geographicPrivacy(f.repo, f.id).blocked.includes('veiled crypt'));
        assert.doesNotMatch(JSON.stringify(geographicContext(f.repo, f.id)), /PRIVATE synthetic entrance/);
    }
    finally {
        f.close();
    }
});
test('hidden name and metadata replies fail visibly in one call without discovery, image, Journal or clock changes', async () => {
    const f = await setup();
    try {
        map(f);
        memory(f, 'Veiled Crypt', 'PRIVATE synthetic entrance.', ['R33'], 'Location', 'GM Only', 'secret');
        const before = state(f);
        let calls = 0;
        for (const reply of [{ text: 'The Veiled Crypt stands nearby.' }, { text: 'A fallen branch creaks.', visual: { kind: 'location', subjectName: 'Veiled Crypt', imageId: 'a'.repeat(64) } }]) {
            const result = await f.say('Describe the surroundings.', async (raw: any) => { calls++; assert.doesNotMatch(JSON.stringify(raw), /Veiled Crypt/); assert.ok(Buffer.byteLength(JSON.stringify(raw)) <= 96 * 1024); return reply; });
            assert.equal(result.status, 'provider_error');
            assert.match(result.text, /unrevealed/);
        }
        const s = state(f);
        assert.equal(calls, 2);
        assert.deepEqual(s.campaign, before.campaign);
        assert.deepEqual(s.journal, before.journal);
        assert.deepEqual(s.discoveries, before.discoveries);
        assert.deepEqual(s.locations, before.locations);
        assert.ok(!s.messages.some(m => m.role === 'gm' && m.text.includes('Veiled Crypt')));
    }
    finally {
        f.close();
    }
});
test('protected site art stays out of candidates while public images and Journal remain compatible', async () => {
    const f = await setup();
    try {
        map(f);
        const lib = new ImageLibrary(f.repo, f.p.images), bytes = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#443322' } }).png().toBuffer();
        const hidden = await lib.upload(f.id, { bytes, type: 'image/png', name: 'Veiled Crypt Forest' }, 'Terrain');
        memory(f, 'Ancient Ring', 'An unrevealed site.', ['Q30'], 'Location', 'GM Only', 'secret');
        const ancient = await lib.upload(f.id, { bytes: await sharp({ create: { width: 12, height: 12, channels: 3, background: '#112211' } }).png().toBuffer(), type: 'image/png', name: 'Ancient Ring Forest' }, 'Terrain');
        assert.ok(!visualContext(f.repo, f.id, 'forest').availableImages.some(a => a.id === ancient.id));
        const safe = await lib.upload(f.id, { bytes: await sharp({ create: { width: 11, height: 11, channels: 3, background: '#443322' } }).png().toBuffer(), type: 'image/png', name: 'Forest canopy' }, 'Terrain');
        const s = state(f);
        s.journal.push({ id: randomUUID(), title: 'Known cairn clue', text: 'A recorded trail passes the cairn.', knowledge: { visibility: 'Party Known', review: 'confirmed', date: s.campaign.date, quarter: s.campaign.quarter, location: s.campaign.location, characterIds: [], sourceMessageIds: [], runId: f.run, turnId: randomUUID(), revision: 1, createdAt: new Date().toISOString(), origin: 'Table GM', hex: 'Q32', memoryIds: [], npcIds: [], decisions: [], discoveries: [], objectives: [] } } as any);
        save(f, s);
        assert.ok(!visualContext(f.repo, f.id, 'forest').availableImages.some(a => a.id === hidden.id));
        assert.ok(visualContext(f.repo, f.id, 'forest').availableImages.some(a => a.id === safe.id));
        assert.match(JSON.stringify(geographicContext(f.repo, f.id).known.journal), /cairn clue/);
        await f.say('Describe the canopy.', async () => ({ text: 'A fallen branch trembles beneath the canopy.' }));
        assert.equal(state(f).messages.at(-1)!.sceneImageId, safe.id);
    }
    finally {
        f.close();
    }
});
test('major unsupported geography fails while minor fiction and uncertain rumors remain allowed; missing map has no invented hexes', async () => {
    const f = await setup();
    try {
        assert.match(geographicDisclosureConflict(f.repo, f.id, { text: 'A river flows ahead.' })!, /unsupported/);
        assert.match(geographicDisclosureConflict(f.repo, f.id, { text: 'A village stands nearby.' })!, /unsupported/);
        assert.equal(geographicDisclosureConflict(f.repo, f.id, { text: 'A fallen tree bears fresh animal tracks.' }), null);
        const established = state(f);
        established.discoveries = [{ coordinate: 'V09', title: 'Recorded river and ford', text: 'The Table GM established a river with a shallow ford here.' }];
        save(f, established);
        assert.equal(geographicDisclosureConflict(f.repo, f.id, { text: 'A river flows ahead.' }), null);
        assert.equal(geographicDisclosureConflict(f.repo, f.id, { text: 'A ford is ahead.' }), null);
        assert.equal(geographicDisclosureConflict(f.repo, f.id, { text: 'An elder claims a village stands nearby, but its location is unconfirmed.' }), null);
        const s = state(f);
        s.campaign.hex = 'NO-MAP';
        save(f, s);
        const c = geographicContext(f.repo, f.id);
        assert.equal(c.current, null);
        assert.deepEqual(c.adjacent, []);
        assert.deepEqual(c.nearby, []);
    }
    finally {
        f.close();
    }
});
test('narrative location memory cannot silently promote a rumor or assign a coordinate', async () => {
    const f = await setup();
    try {
        const text = 'A traveler claims Silent Hall lies somewhere beyond the forest.';
        await f.say('Listen to the traveler.', async () => ({ text, knowledge: { memories: [{ title: 'Silent Hall', summary: text, category: 'Rumor', knowledgeKind: 'rumor', importance: 4, characterIds: [], npcIds: [], significance: 'discovery', evidence: { source: 'reply', excerpt: text } }] } }));
        const m = new SqliteMemoryRepository(f.repo).list(f.id, true).find(m => m.title === 'Silent Hall')!;
        assert.ok(m);
        assert.equal(m.status, 'proposed');
        assert.equal(m.knowledgeKind, 'rumor');
        assert.deepEqual(m.hexIds, []);
        assert.equal(state(f).locations?.some(l => l.name === 'Silent Hall') ?? false, false);
        const store=new SqliteMemoryRepository(f.repo),legacy=store.propose(f.id,{title:'Historic distant ring',summary:'An elder claims a distant ring exists somewhere north.',category:'Location',knowledgeKind:'rumor',visibility:'Party Known',importance:5,storyState:'active',characterIds:[],npcIds:[],hexIds:['V09'],faction:'',quest:''},null,null,{sourceType:'chat',sourceId:null,sessionId:f.run,excerpt:'An elder claims a distant ring exists somewhere north.',origin:'AI-generated',claimType:'statement',visibility:'Party Known',generatedBy:'shared-gm'})!;
        store.review(f.id,legacy.id,legacy.revision,'approve','Synthetic old auto-capture');
        const beforeLegacy=structuredClone(store.get(f.id,legacy.id));assert.deepEqual(geographicContext(f.repo,f.id).known.accounts.find(a=>a.id===legacy.id)!.hexes,[]);assert.deepEqual(store.get(f.id,legacy.id),beforeLegacy);
        assert.equal(visualContext(f.repo,f.id,'Historic distant ring').entities.find(e=>e.id===legacy.id)!.hex,undefined);
        site(f,'Historic distant ring','V07','Rumored');assert.deepEqual(geographicContext(f.repo,f.id).known.accounts.find(a=>a.id===legacy.id)!.hexes,['V07']);assert.deepEqual(store.get(f.id,legacy.id),beforeLegacy);
    }
    finally {
        f.close();
    }
});
test('context byte budget preserves current and immediate exits under oversized authored text', async () => {
    const f = await setup();
    try {
        map(f);
        for (const h of ['Q32', 'P31', 'P33', 'Q30', 'Q34', 'R31', 'R33'])
            for (let i = 0; i < 4; i++)
                site(f, ('Long landmark ' + i + ' ' + h).padEnd(100, 'x'), h, 'Discovered');
        const s = state(f);
        for (const l of s.locations ?? [])
            l.notes = 'Long descriptive text. '.repeat(200);
        save(f, s);
        const c = geographicContext(f.repo, f.id, { radius: 3 });
        assert.ok(Buffer.byteLength(JSON.stringify(c)) <= GEOGRAPHY_CONTEXT_BYTES);
        assert.equal(c.adjacent.length, 6);
        assert.equal(c.current!.coordinate, 'Q32');
        assert.deepEqual(c, geographicContext(f.repo, f.id, { radius: 3 }));
    }
    finally {
        f.close();
    }
});
test('Q36 to Q34 to Q32 preserves the accepted partial quarter and saved Forest talent outcome', async () => {
    const f = await setup('Plains');
    try {
        const calibration = f.repo.db.prepare("SELECT value FROM geography_meta WHERE key='calibration'").get()!.value;
        map(f);
        f.repo.db.prepare("INSERT INTO geography_meta VALUES ('calibration',?)").run(calibration);
        const s = state(f);
        s.campaign.hex = 'Q36';
        s.campaign.terrain = 'Plains';
        const ch = s.characters.find(c => c.id === f.leader.id)!;
        ch.profession = 'Hunter';
        ch.sheet = { ...ch.sheet, profession: 'Hunter', willpower: '4', talents: [{ name: 'Path of the Forest', rank: '1', type: 'P' }] };
        save(f, s);
        await f.declare();
        await f.say(`[Saved roll: ${f.roll()}]`);
        assert.equal(state(f).campaign.hex, 'Q34');
        assert.equal(state(f).campaign.quarter, 'Morning');
        const failed = f.roll('Survival', f.leader.id, 3), before = structuredClone(state(f).dice!.find(d => d.id === failed)!);
        const { applyTalent } = await import('../src/server/gameplay/roll-talents');
        applyTalent(f.repo, { campaignId: f.id, actorId: f.leader.id, rollId: failed, choice: 'forest-navigation:1', operationId: randomUUID(), revision: before.phase7!.revision }, f.principal, f.file);
        assert.equal(state(f).campaign.hex, 'Q34');
        let calls = 0;
        await f.say(`[Saved roll: ${failed}]`, async (c: any) => { calls++; assert.equal(c.journeyAuthority.currentHex, 'Q32'); assert.equal(c.mapContext.current.coordinate, 'Q32'); assert.equal(c.mapContext.current.terrain, 'Forest'); assert.equal(c.clock.quarter, 'Day'); return { text: 'At Q32 the recorded Forest surrounds you; the morning trek has ended and Day begins.' }; });
        assert.equal(calls, 1);
        assert.equal(state(f).campaign.hex, 'Q32');
        assert.equal(state(f).calendarState!.elapsedQuarters, 1);
        assert.deepEqual(state(f).dice!.find(d => d.id === failed)!.result, before.result);
        assert.equal(state(f).characters.find(c => c.id === f.leader.id)!.sheet!.willpower, '3');
        const reopen = new SqliteCampaignRepository(f.p.database, { readOnly: true });
        try {
            assert.equal(geographicContext(reopen, f.id).current!.coordinate, 'Q32');
            assert.equal(reopen.get(f.id)!.session.campaign.quarter, 'Day');
        }
        finally {
            reopen.close();
        }
    }
    finally {
        f.close();
    }
});
test('Location and Rumor captures stay unlocated and private geographic metadata never becomes public canon', async () => {
    const f = await setup();
    try {
        for (const [title, category, kind] of [['Distant ring', 'Location', 'rumor'], ['Distant stones', 'Rumor', 'rumor'], ['Concealed passage', 'Location', 'secret']] as const) {
            const text = `A traveler mentions ${title}, without establishing its position.`;
            await f.say('Listen to the account.', async () => ({ text, knowledge: { memories: [{ title, summary: text, category, knowledgeKind: kind, importance: 4, characterIds: [], npcIds: [], significance: 'clue', evidence: { source: 'reply', excerpt: text } }] } }));
            const store = new SqliteMemoryRepository(f.repo), m = store.list(f.id, true).find(m => m.title === title)!;
            assert.ok(m);
            assert.deepEqual(m.hexIds, []);
            assert.equal(m.status, 'proposed');
            assert.equal(m.knowledgeKind, kind);
            assert.equal(m.visibility, kind === 'secret' ? 'GM Only' : 'Party Known');
            if (kind === 'secret')
                assert.equal(store.get(f.id, m.id), null);
        }
    }
    finally {
        f.close();
    }
});
