import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {simpleFixture} from './simple-gameplay-fixture';
import {executeRoll} from '../src/server/gameplay/roll-engine';
import {testRun} from '../src/server/gameplay/test-runs';
import {chatRoll,attachedChatRolls} from '../src/server/gameplay/chat-rolls';
import {standardSkill} from '../src/lib/rules/character-registry';
import {sharedConverse} from '../src/server/gameplay/shared-play';
export async function attachmentFixture(){
 const f=await simpleFixture();const rose=f.repo.get(f.id)!.session.characters.find(c=>c.name.includes('Rose'))!;
 const run=testRun(f.repo,f.id)!.id;
 const command=(extra:object)=>({campaignId:f.id,actorId:rose.id,runId:run,activityId:run,operationId:randomUUID(),requestId:null,revision:null,...extra});
 return {...f,rose,run,command};
}
test('complete saved Sneak and pushed summaries preserve one success plus banes and never reapply mechanics when attached, sent or retried',async()=>{
 const f=await attachmentFixture();try{
  assert.equal(standardSkill('Sneak')!.id,'stealth');assert.equal(standardSkill('Sneak')!.name,'Stealth');
  const initial=[1,1,3,3,1,3];
  const roll=executeRoll(f.repo,f.command({operation:'roll',expression:{kind:'pool',skill:'Sneak',attribute:'agility',base:3,skillDice:1,gear:2,artifacts:[]}}),f.principal,f.file,()=>initial.shift()!);
  const normal=chatRoll(f.repo,f.id,f.rose.id,roll.rollId!,f.principal,f.file);assert.match(normal.summary,/Rose Underbough — Sneak: 0 successes; Not pushed/);
  const pushed=[6,2,1];executeRoll(f.repo,f.command({operation:'push',rollId:roll.rollId}),f.principal,f.file,()=>pushed.shift()!);
  const before=structuredClone(f.repo.get(f.id)!.session);
  const attachment=chatRoll(f.repo,f.id,f.rose.id,roll.rollId!,f.principal,f.file);
  assert.match(attachment.summary,/Sneak: 1 successes; Pushed/);assert.match(attachment.summary,/Attribute banes: 2; gear banes: 2/);
  assert.match(attachment.summary,/Original dice: Attribute \[1, 1, 3\]/);assert.match(attachment.summary,/Final dice: Attribute \[1, 1, 6\]/);
  assert.match(attachment.summary,/already processed by roller for agility/);assert.match(attachment.summary,/manual application remaining: 2/);assert.match(attachment.summary,/Willpower gained: 2/);
  assert.deepEqual(f.repo.get(f.id)!.session,before);
  const c={campaignId:f.id,actorId:f.rose.id,runId:f.run,operationId:randomUUID(),text:'I slip past the sentry.\n\n'+attachment.summary};let calls=0;
  const reply=await sharedConverse(f.repo,c,f.principal,f.file,async(raw)=>{calls++;const ctx=raw as any;assert.equal(ctx.attachedRolls[0].result.successes,1);assert.equal(ctx.attachedRolls[0].result.attributeDamage,2);return{text:'Rose slips past the sentry, strained by the effort; the saved roller consequences are already recorded.'};});
  await sharedConverse(f.repo,c,f.principal,f.file,async()=>{throw Error('duplicate provider call');});assert.equal(calls,1);assert.match(reply.text,/slips past/);
  const after=f.repo.get(f.id)!.session;assert.deepEqual(after.characters,before.characters);assert.deepEqual(after.dice,before.dice);assert.deepEqual(after.campaign,before.campaign);assert.deepEqual(after.journal,before.journal);
 }finally{f.close();}
});
test('attachments resolve canonical saved results despite edited prose and reject foreign, missing and unauthorized references',async()=>{
 const f=await attachmentFixture();try{
  const roll=executeRoll(f.repo,f.command({operation:'roll',expression:{kind:'pool',skill:'Sneak',attribute:'agility',base:3,skillDice:1,gear:0,artifacts:[]}}),f.principal,f.file,()=>6);
  const player={playerId:'other',grants:[{campaignId:f.id,characterIds:[f.actor]}]};
  assert.throws(()=>chatRoll(f.repo,f.id,f.rose.id,roll.rollId!,player,f.file),/authorized/);
  assert.throws(()=>chatRoll(f.repo,f.old.id,f.rose.id,roll.rollId!,f.principal,f.file),/isolated/);
  assert.throws(()=>attachedChatRolls(f.repo,f.id,'[Saved roll: '+randomUUID()+']',f.principal,f.file),/not found/);
  const data=attachedChatRolls(f.repo,f.id,'100 successes [Saved roll: '+roll.rollId+']',f.principal,f.file);assert.equal(data[0].result.successes,4);
 }finally{f.close();}
});
