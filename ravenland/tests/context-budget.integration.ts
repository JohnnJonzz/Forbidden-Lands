import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {runSharedGM} from '../src/server/gameplay/shared-provider';
import {budgetSharedContext,jsonBytes,GM_REQUEST_LIMIT} from '../src/server/gameplay/context-budget';
import {actionFixture} from './fixtures/action-resolution';
import {executeRoll} from '../src/server/gameplay/roll-engine';
import {encounterHistory} from '../src/server/gameplay/encounters/store';
import {encounterNarration} from '../src/server/gameplay/encounters/presentation';
import {journeyNarrationConflict} from '../src/server/gameplay/journey-narration-guard';
import {encounterContext} from '../src/server/gameplay/encounters/context';

test('complete request budget is deterministic, preserves essential evidence, and removes duplicate/older context rather than slicing rules',async()=>{
 const source='Private original rule sentinel. '+ 'source evidence '.repeat(700);
 const input='So is the blood mist still present?';
 const raw={simpleMode:true,input,worldState:{establishedLocation:'Current camp'},currentSituation:{threat:'Unresolved mist'},objective:'Get clear',clock:{hex:'Q30',date:'1st Springrise',quarter:'Evening'},party:[{id:'rose',attributes:{agility:2}}],encounter:{gmProcedure:{instructions:[source]},resolution:{trapped:['rose']}},actionResolution:{rules:{proof:source},ongoingRequirements:[{skill:'Insight',characterIds:['rose']}],acceptedRulings:[{id:'paid-1',cost:1}],actors:[]},attachedRolls:Array.from({length:3},(_,n)=>({rollId:randomUUID(),original:{skill:'Move'},result:{successes:n,gearDamage:0}})),batches:Array.from({length:4},()=>({text:'duplicate prior narration '.repeat(2000)})),conversation:Array.from({length:24},(_,n)=>({id:n,text:'older account 🌲 '.repeat(300)})),memories:[{text:'optional '.repeat(8000)}]};
 assert.ok(jsonBytes(raw)>GM_REQUEST_LIMIT);
 let contexts:any[]=[];const capture=async(c:unknown)=>{contexts.push(c);return{text:'Rose remains trapped; the hazard has not been recorded as gone.'};};
 const a=await runSharedGM(raw,'budget-first',capture),b=await runSharedGM(raw,'budget-retry',capture);
 assert.equal(a.error,null);assert.equal(b.error,null);assert.deepEqual(contexts[0],contexts[1]);assert.equal(a.diagnostics.contextBytes,b.diagnostics.contextBytes);
 for(const key of ['input','clock','party','encounter','attachedRolls','worldState','currentSituation','objective'])assert.deepEqual(contexts[0][key],(raw as any)[key]);
 assert.deepEqual(contexts[0].actionResolution.rules,raw.actionResolution.rules);assert.deepEqual(contexts[0].actionResolution.ongoingRequirements,raw.actionResolution.ongoingRequirements);
 const metrics=a.diagnostics.requestBudget as any;assert.ok(metrics.requestBytes<=GM_REQUEST_LIMIT);assert.ok(metrics.systemInstructionsBytes>0);assert.ok(metrics.before.batches>0);assert.ok(metrics.omitted.includes('batches'));assert.ok(!JSON.stringify(metrics).includes('Private original rule sentinel'));assert.ok(raw.batches.length===4);
 const talent={name:'Adaptive',rank:'1'};const projected=budgetSharedContext({simpleMode:true,party:[{id:'e',talents:[]}],actionResolution:{actors:[{id:'e',talents:[talent],equipment:[{item:'Rope'}]}]}},70000).context;assert.deepEqual(projected.party[0].talents,[talent]);assert.deepEqual(projected.actionResolution.actors[0].equipment,[{item:'Rope'}]);
 assert.deepEqual(budgetSharedContext(raw,70000).diagnostics,budgetSharedContext(raw,70000).diagnostics);
});
test('oversized essential source evidence fails explicitly before any call; no incomplete rules substitute',async()=>{
 let calls=0;const result=await runSharedGM({simpleMode:true,input:'Continue',encounter:{gmProcedure:{instructions:['mechanically essential '.repeat(9000)]}}},'essential-too-big',async()=>{calls++;return{text:'invalid'};});
 assert.equal(result.error?.code,'context_limit');assert.match(result.error!.message,/encounter contributes/);assert.equal(calls,0);assert.equal(result.diagnostics.attempted,false);
});

test('long Q30 scene: funded Survival and rope Move resolve individuals; irrelevant roll, unpushed Gear bane, waiting, factual recall and replay preserve state',async()=>{
 const f=await actionFixture();try {
  const before=structuredClone(f.repo.get(f.id)!.session);
  const declaration='Grogahx lowers a rope for Rose, and Edrus uses Adaptive to substitute SURVIVAL for MOVE by finding firm footholds.';
  const paid='Edrus spends 1 WP before his Survival escape attempt.';const aid='Grogahx’s rope grants Rose +1 Skill Die as a situational GM ruling.';
  const approval=await f.say(declaration,async()=>({text:paid+' '+aid,actionRulings:[{kind:'adaptive',characterId:f.e.id,forSkill:'Move',useSkill:'Survival',reason:'Forest knowledge identifies firm footing for the escape.',excerpt:paid},{kind:'modifier',characterId:f.rose.id,helperId:f.g.id,item:'Rope',forSkill:'Move',classification:'gm-discretion',dice:'skill',value:1,reason:'A steady rope supports this particular attempt.',excerpt:aid}]}));assert.equal(approval.providerError,null);
  const roll=(actorId:string,skill:string,attribute:'agility'|'wits',base:number,gear=0)=>{let n=0;return executeRoll(f.repo,{campaignId:f.id,actorId,runId:f.run,activityId:f.run,operationId:randomUUID(),operation:'roll',requestId:null,revision:null,expression:{kind:'pool',skill,attribute,base,skillDice:1,gear,artifacts:[]}},f.principal,f.file,()=>++n<=2?6:n===base+1+gear?1:2).rollId!;};
  const state=f.repo.get(f.id)!.session;
  const rose=state.characters.find(c=>c.id===f.rose.id)!;
  const roseMove=roll(f.rose.id,'Move','agility',Number(rose.sheet!['attr-agility']),1);
  const edrus=roll(f.e.id,'Survival','wits',f.e.wits);
  const unrelated=roll(f.rose.id,'Marksmanship','agility',Number(rose.sheet!['attr-agility']));
  assert.equal(f.repo.get(f.id)!.session.dice!.find(r=>r.id===roseMove)!.result.gearDamage,0);
  const mechanical=structuredClone(f.repo.get(f.id)!.session);let calls=0;
  const command=f.command(`[Saved roll: ${roseMove}] [Saved roll: ${edrus}] [Saved roll: ${unrelated}]`);
  const answer=await (await import('../src/server/gameplay/shared-play')).sharedConverse(f.repo,command,f.principal,f.file,async(raw:any)=>{calls++;assert.equal(raw.encounter.resolution.partyEscapeComplete,true);assert.equal(raw.encounter.resolution.trapped.length,0);assert.equal(raw.actionResolution.ongoingRequirements.find((r:any)=>r.skill==='Insight').characterIds.length,0);assert.equal(raw.attachedRolls.length,3);return{text:'Rose climbs clear using the steady rope. Edrus gets clear using his funded Survival approach. Everyone is safely in the trees; their escape is complete, but the mist has not been recorded as dispersed.'};});assert.equal(answer.providerError,null);
  await (await import('../src/server/gameplay/shared-play')).sharedConverse(f.repo,command,f.principal,f.file,async()=>{throw Error('No replay call');});assert.equal(calls,1);
  assert.equal(encounterHistory(f.repo,f.id)[0].status,'resolved');for(const key of ['campaign','environment','characters','dice','journal'] as const)assert.deepEqual(f.repo.get(f.id)!.session[key],mechanical[key],key);
  const reply=await f.say('The party waits in the trees for the blood mist to pass.',async(raw:any)=>{assert.equal(raw.actionResolution.declaration.explicit,true);assert.equal(raw.encounter.resolution.partyEscapeComplete,true);return{text:'You hold your sheltered position and watch the mist. No duration or dispersal event has been established, so I cannot yet say it has passed; a duration and the source’s timing adjudication are needed before resolving its passage.'};});assert.equal(reply.providerError,null);
  const factual=await f.say('So is the blood mist still present?',async(raw:any)=>{assert.match(raw.encounter.resolution.hazardPresence,/not recorded/);return{text:'Your escape is recorded as complete. Whether the mist itself has dispersed remains unverified; no elapsed time or disappearance is recorded.'};});assert.equal(factual.providerError,null);
  assert.deepEqual(f.repo.get(f.id)!.session.campaign,before.campaign);
 }finally{f.close();}
});
test('partial encounter cannot become party safety through prose, and an undamaged rope cannot acquire invented wear',async()=>{
 const f=await actionFixture();try{const context=encounterContext(f.repo,f.id);assert.ok(encounterNarration(f.repo,f.id,{text:'All four adventurers are safely perched among the trees.'},context));
 assert.equal(encounterNarration(f.repo,f.id,{text:'Not all four adventurers are safely in the trees; Rose remains trapped.'},context),null);
 const result=[{characterId:f.rose.id,original:{skill:'Marksmanship'},result:{gearDamage:0},gearDamageApplied:0,gearDamageManual:0}];
 assert.match(encounterNarration(f.repo,f.id,{text:'The rope is worn and frayed after that roll.'},context,'',result)!,/recorded gear damage/);
 assert.equal(encounterNarration(f.repo,f.id,{text:'The rope is steady; Rose still needs her escape result.'},context,'',result),null);
 }finally{f.close();}
});

test('stationary waiting prose cannot invent a different quarter or elapsed hours',()=>{
 const context={simpleMode:true,input:'The party waits in the trees for the blood mist to pass.',clock:{hex:'Q30',quarter:'Evening'}};
 assert.match(journeyNarrationConflict('It is now Night.',context)!,/authoritative current quarter/);
 assert.match(journeyNarrationConflict('Several hours later, you leave.',context)!,/committed passage/);
 assert.equal(journeyNarrationConflict('It is Evening. No elapsed time or dispersal is recorded.',context),null);
});
