import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { actorReadiness, actionRuleEvidence, validateActionRulings, commitActionRulings } from '../src/server/gameplay/action-resolution';
import { sharedConverse } from '../src/server/gameplay/shared-play';
import { executeRoll } from '../src/server/gameplay/roll-engine';
import { writeStationarySession } from '../src/server/gameplay/completion';
import { encounterHistory } from '../src/server/gameplay/encounters/store';
import { chatRoll } from '../src/server/gameplay/chat-rolls';
const input = 'Grogahx lowers a rope for Rose, and Edrus uses Adaptive to substitute SURVIVAL for MOVE by reading the forest floor for firm footholds.';
import {actionFixture} from './fixtures/action-resolution';
function accepted(f: Awaited<ReturnType<typeof actionFixture>>) { const adaptive = 'Edrus spends 1 WP on Adaptive before rolling Survival for the Move escape, using his knowledge of firm forest footing.'; const aid = 'Grogahx’s steady rope gives Rose +1 Skill Die for this attempt as a situational GM ruling, not a universal rope bonus.'; return { text: adaptive + ' ' + aid + ' Rose rolls Move with that adjustment; Edrus rolls Survival. While they remain engulfed, the published Insight check still applies each established round; no round or damage is inferred here.', rolls: [{ characterId: f.rose.id, skill: 'Move' }, { characterId: f.e.id, skill: 'Survival' }], actionRulings: [{ kind: 'adaptive' as const, characterId: f.e.id, forSkill: 'Move', useSkill: 'Survival', reason: 'Forest knowledge identifies firm footing for this escape.', excerpt: adaptive }, { kind: 'modifier' as const, characterId: f.rose.id, helperId: f.g.id, item: 'Rope', forSkill: 'Move', classification: 'gm-discretion' as const, dice: 'skill' as const, value: 1, reason: 'The lowered, steady rope supports this particular climb.', excerpt: aid }] }; }
test('accepted rope and Adaptive declarations go to source-backed outstanding mechanics; one pre-roll WP, no replayed pushed-roll consequences', async () => {
    const f = await actionFixture();
    try {
        const before = structuredClone(f.repo.get(f.id)!.session), rowBefore = structuredClone(encounterHistory(f.repo, f.id)[0]);
        const rules = actionRuleEvidence(f.repo, f.id);
        assert.ok(rules.adaptive);
        assert.equal(rules.adaptive.cost, 1);
        assert.match(rules.adaptive.text, /about to roll/);
        assert.ok(rules.helping);
        assert.ok(rules.broken.some(r => r.text));
        let calls = 0;
        const c = f.command(input);
        const result = await sharedConverse(f.repo, c, f.principal, f.file, async (raw: any) => { calls++; assert.equal(raw.actionResolution.declaration.explicit, true); assert.equal(raw.actionResolution.actors.find((a: any) => a.id === f.e.id).readiness.unrestricted, true); assert.equal(raw.actionResolution.encounterState.trapped.length, 2); assert.deepEqual(raw.actionResolution.ongoingRequirements.find((r: any) => r.skill === 'Insight').characterIds.sort(), [f.e.id, f.rose.id].sort()); assert.ok(raw.actionResolution.recentProcessedRolls.every((r: any) => r.pushed && r.attributeDamageAlreadyProcessed === 1)); assert.match(raw.encounter.gmProcedure.instructions.join(' '), /INSIGHT/); return accepted(f); });
        assert.equal(result.providerError, null);
        assert.doesNotMatch(result.text, /would you like|do you want|do you wish/i);
        const after = f.repo.get(f.id)!.session;
        assert.equal(Number(after.characters.find(c => c.id === f.e.id)!.sheet!.willpower), Number(before.characters.find(c => c.id === f.e.id)!.sheet!.willpower) - 1);
        assert.deepEqual(after.dice, before.dice);
        assert.deepEqual(after.campaign, before.campaign);
        assert.deepEqual(after.environment, before.environment);
        assert.deepEqual(after.journal, before.journal);
        const row = encounterHistory(f.repo, f.id)[0];
        assert.equal(row.status, 'presented');
        assert.deepEqual(row.draws, rowBefore.draws);
        assert.equal(row.messageId, rowBefore.messageId);
        assert.equal(row.rulings!.filter(r => r.kind === 'adaptive').length, 1);
        assert.equal(row.rulings!.find(r => r.kind === 'modifier')!.source, null);
        await sharedConverse(f.repo, c, f.principal, f.file, async () => { throw Error('No replay provider'); });
        assert.equal(calls, 1);
        assert.deepEqual(f.repo.get(f.id)!.session.characters, after.characters);
        await f.say(input, async () => accepted(f));
        assert.deepEqual(f.repo.get(f.id)!.session.characters, after.characters);
        assert.equal(encounterHistory(f.repo, f.id)[0].rulings!.filter(r => r.kind === 'adaptive').length, 1);
        const id = executeRoll(f.repo, { campaignId: f.id, actorId: f.e.id, runId: f.run, activityId: f.run, operationId: randomUUID(), operation: 'roll', requestId: null, revision: null, expression: { kind: 'pool', skill: 'Survival', attribute: 'wits', base: f.e.wits, skillDice: 2, gear: 0, artifacts: [] } }, f.principal, f.file, () => 6).rollId!;
        const card = chatRoll(f.repo, f.id, f.e.id, id, f.principal, f.file);
        assert.equal(card.original.skill, 'Survival');
        assert.equal(card.substitution!.forSkill, 'Move');
        const wp = f.repo.get(f.id)!.session.characters.find(c => c.id === f.e.id)!.sheet!.willpower;
        await f.say(`[Saved roll: ${id}]`, async () => ({ text: 'Edrus gets clear using the accepted Survival approach. Rose still needs her own escape result.' }));
        assert.ok(encounterHistory(f.repo, f.id)[0].progress!.escapedCharacterIds.includes(f.e.id));
        assert.equal(f.repo.get(f.id)!.session.characters.find(c => c.id === f.e.id)!.sheet!.willpower, wp);
    }
    finally {
        f.close();
    }
});
test('Broken and unknown actors cannot be assumed capable; no unsupported roll request, talent cost or blanket rope rule', async () => { const f = await actionFixture(); try {
    let s = f.repo.get(f.id)!.session;
    const e = s.characters.find(c => c.id === f.e.id)!;
    e.agility = 0;
    e.sheet!['attr-agility'] = '0';
    f.repo.db.exec('BEGIN');
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec('COMMIT');
    assert.deepEqual(actorReadiness(e).brokenAttributes, ['agility']);
    const before = structuredClone(f.repo.get(f.id)!.session);
    const denied = await f.say(input, async () => accepted(f));
    assert.ok(denied.providerError);
    assert.deepEqual(f.repo.get(f.id)!.session.characters, before.characters);
    const clarified = await f.say(input, async (raw: any) => { assert.equal(raw.actionResolution.actors.find((a: any) => a.id === f.e.id).readiness.unrestricted, false); return { text: 'Edrus’s Agility is zero: that Broken restriction must be resolved before his proposed roll. The rope remains a valid rescue approach; Grogahx can act, and the existing source adjudication determines pulling him to safety. No additional confirmation of the declared rope action is needed.' }; });
    assert.equal(clarified.providerError, null);
    s = f.repo.get(f.id)!.session;
    s.characters.find(c => c.id === f.rose.id)!.sheet!['attr-agility'] = '';
    f.repo.db.exec('BEGIN');
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec('COMMIT');
    assert.ok(actorReadiness(s.characters.find(c => c.id === f.rose.id)!).unknownAttributes.includes('agility'));
    const response = await f.say('Rose climbs the rope.', async () => ({ text: 'Rose rolls Move now.', rolls: [{ characterId: f.rose.id, skill: 'Move' }] }));
    assert.ok(response.providerError);
    assert.equal(encounterHistory(f.repo, f.id)[0].status, 'presented');
}
finally {
    f.close();
} });
test('Adaptive is before-roll, owned, authorized and source-verified; a question or an old Survival UUID cannot become a free Move result', async () => { const f = await actionFixture(); try {
    const old = f.roll('Survival', f.e.id);
    assert.equal(chatRoll(f.repo, f.id, f.e.id, old, f.principal, f.file).substitution, undefined);
    assert.ok(validateActionRulings(f.repo, f.id, 'Can Edrus use Adaptive with Survival for Move?', accepted(f), f.principal));
    const other = { ...f.principal, grants: [{ campaignId: f.id, characterIds: [f.g.id] }] };
    assert.match(validateActionRulings(f.repo, f.id, input, accepted(f), other)!, /authorization/);
    const invalid = accepted(f);
    invalid.text += ' Every rope always adds a fixed bonus.';
    assert.match(validateActionRulings(f.repo, f.id, input, invalid, f.principal)!, /universal/);
    const before = structuredClone(f.repo.get(f.id)!.session.dice);
    await f.say(input, async () => accepted(f));
    assert.equal(chatRoll(f.repo, f.id, f.e.id, old, f.principal, f.file).substitution, undefined);
    assert.deepEqual(f.repo.get(f.id)!.session.dice, before);
}
finally {
    f.close();
} });

test('helper capability, published assistance limits and accepted-cost rollback are enforced', async () => {
 const f = await actionFixture();
 try {
  const reply = accepted(f), aid = reply.actionRulings[1];
  const published = {...reply, actionRulings: [{...aid, classification: 'published-assistance' as const}]};
  assert.equal(validateActionRulings(f.repo, f.id, input, published, f.principal), null);
  assert.match(validateActionRulings(f.repo, f.id, input, {...published, actionRulings: [...published.actionRulings, ...published.actionRulings]}, f.principal)!, /distinct helpers/);
  const before = structuredClone(f.repo.get(f.id)!.session);
  f.repo.db.exec('BEGIN');
  commitActionRulings(f.repo, f.id, randomUUID(), input, reply, f.principal);
  assert.equal(Number(f.repo.get(f.id)!.session.characters.find(c => c.id === f.e.id)!.sheet!.willpower), Number(before.characters.find(c => c.id === f.e.id)!.sheet!.willpower)-1);
  f.repo.db.exec('ROLLBACK');
  assert.deepEqual(f.repo.get(f.id)!.session, before);
  assert.equal(encounterHistory(f.repo, f.id)[0].rulings, undefined);
  const s = f.repo.get(f.id)!.session;
  s.characters.find(c => c.id === f.g.id)!.sheet!['attr-strength'] = '0';
  f.repo.db.exec('BEGIN'); writeStationarySession(f.repo, f.id, s); f.repo.db.exec('COMMIT');
  assert.match(validateActionRulings(f.repo, f.id, input, reply, f.principal)!, /helper/);
 } finally {f.close();}
});
