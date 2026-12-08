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
export async function setup(terrain = 'Dark Forest') {
    const f = await simpleFixture(), oldMap = process.env.RAVENLAND_MAP_PATH;
    const image = join(f.root, 'map.png');
    writeFileSync(image, await sharp({ create: { width: 300, height: 300, channels: 3, background: '#334433' } }).png().toBuffer());
    process.env.RAVENLAND_MAP_PATH = image;
    const store = new SqliteMapStore(f.repo);
    const hex = (coordinate: string, row: number, t = terrain) => ({ coordinate, column: 21, row, terrain: t, region: 'Test region', printedFeatures: coordinate === 'V07' ? ['Hidden Needle Ruin'] : [], waterways: [], routes: [] });
    store.import({ source: { name: 'Disposable staggered hex map', checksum: 'fixture' }, hexes: [hex('V09', 4), hex('V07', 3), hex('V05', 2), hex('V03', 1)], edges: [['V09', 'V07'], ['V07', 'V09'], ['V07', 'V05'], ['V05', 'V03']] }, true);
    f.repo.db.prepare("INSERT INTO geography_meta VALUES ('calibration',?)").run(JSON.stringify({ grid: { originX: 0, originY: 0, horizontal: 30, vertical: 30, orientation: 'flat', stagger: 'odd', verified: true, landmarks: [] }, imageChecksum: mapImage()!.checksum }));
    const r = f.repo.get(f.id)!;
    Object.assign(r.session.campaign, { hex: 'V09', terrain, date: '1st Springrise, 1165', quarter: 'Morning', location: 'Thornmere' });
    f.repo.db.exec('BEGIN');
    writeStationarySession(f.repo, f.id, r.session);
    f.repo.db.exec('COMMIT');
    const chars = f.repo.get(f.id)!.session.characters, leader = chars.find(c => c.name.includes('Grogahx'))!, watch = chars.find(c => c.name.includes('Rose'))!, run = testRun(f.repo, f.id)!.id;
    const command = (text: string) => ({ campaignId: f.id, actorId: f.actor, runId: run, operationId: randomUUID(), text });
    const say = (text: string, narrator: any = async (c: any) => ({ text: c.journeyTransition?.notice ?? 'The forest stands quietly.' })) => sharedConverse(f.repo, command(text), f.principal, f.file, narrator);
    const declare = () => say(`The party travels north. ${leader.name} leads the way, ${watch.name} keeps watch, and the others hike.`);
    const roll = (skill = 'Survival', character = leader.id, value: number | (() => number) = 6) => executeRoll(f.repo, { campaignId: f.id, actorId: character, runId: run, activityId: run, operationId: randomUUID(), requestId: null, revision: null, operation: 'roll', expression: { kind: 'pool', skill, attribute: 'wits', base: 3, skillDice: 1, gear: 0, artifacts: [] } }, f.principal, f.file, typeof value === 'function' ? value : () => value).rollId!;
    return { ...f, store, leader, watch, run, command, say, declare, roll, close() { f.close(); if (oldMap === undefined)
            delete process.env.RAVENLAND_MAP_PATH;
        else
            process.env.RAVENLAND_MAP_PATH = oldMap; } };
}
export function state(f: Awaited<ReturnType<typeof setup>>) { return f.repo.get(f.id)!.session; }
