import {randomUUID} from 'node:crypto';
import {ongoingEncounterFixture} from './ongoing-encounter';
import {executeRoll} from '../../src/server/gameplay/roll-engine';
import {writeStationarySession} from '../../src/server/gameplay/completion';
import {encounterHistory,saveEncounter} from '../../src/server/gameplay/encounters/store';
export async function actionFixture() {
    const f = await ongoingEncounterFixture();
    const s = f.repo.get(f.id)!.session, g = s.characters.find(c => c.name.includes('Grogahx'))!, e = s.characters.find(c => c.name.includes('Edrus'))!, rose = s.characters.find(c => c.name.includes('Rose'))!, ely = s.characters.find(c => c.name.includes('Elyanna'))!;
    g.sheet = { ...g.sheet, gear: [...(g.sheet?.gear ?? []), { item: 'Rope', quantity: '1', weight: 'Normal', notes: '' }] };
    e.kin = 'Human';
    e.sheet = { ...e.sheet, kin: 'Human', willpower: '3', talents: [{ name: 'Adaptive', rank: '1', type: 'K' }] };
    for (const c of s.characters) {
        c.agility = 3;
        c.sheet = { ...c.sheet, 'attr-strength': String(c.strength), 'attr-agility': '3', 'attr-wits': String(c.wits), 'attr-empathy': String(c.empathy), 'skill-survival': '2', 'attr-agility-regular': '3' };
    }
    f.repo.db.exec('BEGIN');
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec('COMMIT');
    const oldRolls = [];
    for (const ch of [e, rose]) {
        let n = 0;
        const id = executeRoll(f.repo, { campaignId: f.id, actorId: ch.id, runId: f.run, activityId: f.run, requestId: null, revision: null, operationId: randomUUID(), operation: 'roll', expression: { kind: 'pool', skill: 'Move', attribute: 'agility', base: 3, skillDice: 0, gear: 0, artifacts: [] } }, f.principal, f.file, () => n++ === 0 ? 1 : 2).rollId!;
        executeRoll(f.repo, { campaignId: f.id, actorId: ch.id, runId: f.run, activityId: f.run, requestId: null, revision: null, operationId: randomUUID(), operation: 'push', rollId: id }, f.principal, f.file, () => 2);
        oldRolls.push(id);
    }
    const row = encounterHistory(f.repo, f.id)[0];
    row.progress = { escapedCharacterIds: [g.id, ely.id], trappedCharacterIds: [e.id, rose.id], usedRollIds: oldRolls, actions: [{ replyId: randomUUID(), input: 'The party previously attempted to escape by climbing.', kind: 'accepted-continuation', rolls: oldRolls.map((id, i) => ({ id, characterId: [e.id, rose.id][i], skill: 'Move', successes: 0 })) }] };
    saveEncounter(f.repo, row);
    return { ...f, g, e, rose, ely, oldRolls };
}
