import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {unlinkSync} from 'node:fs';
import {simpleFixture} from './simple-gameplay-fixture';
import {ImageLibrary} from '../src/server/images/library';
import {SqliteMemoryRepository} from '../src/server/ai/memory';
import {SqliteCampaignRepository} from '../src/server/sqlite';
import {sharedConverse,submitBatch} from '../src/server/gameplay/shared-play';
import {testRun} from '../src/server/gameplay/test-runs';
import {knowledgeContext} from '../src/server/gameplay/knowledge';
import {selectVisual,visualContext} from '../src/server/gameplay/living-visuals';
import {writeStationarySession} from '../src/server/gameplay/completion';
import {supportedAccount,repeatedJournal} from '../src/server/gameplay/living-continuity';
async function setup(){
 const f=await simpleFixture(),library=new ImageLibrary(f.repo,f.p.images);let color=0;
 const image=async(name:string,category:'NPC'|'Terrain'|'Location'='NPC')=>library.upload(f.id,{bytes:await sharp({create:{width:12,height:12,channels:3,background:{r:20+color++*15,g:70,b:80}}}).png().toBuffer(),type:'image/png',name},category);
 const run=testRun(f.repo,f.id)!.id;
 const say=(text:string,narrator:any)=>sharedConverse(f.repo,{campaignId:f.id,actorId:f.actor,runId:run,operationId:randomUUID(),text},f.principal,f.file,narrator);
 return {...f,image,say,run};
}
const introduction='Elda is an elderly human woman tending a warding ritual. Elda claims the blight affects Thornmere livestock. She points Rose to a broken stone bridge beside the northern stream; she fears the villagers will destroy her wards.';
const metadata=()=>({memories:[{title:'Elda',summary:introduction,category:'NPC',knowledgeKind:'fact',importance:4,characterIds:[],npcIds:[],significance:'discovery',evidence:{source:'reply',excerpt:introduction.slice(0,190)}}],journal:{title:'Elda and the warding ritual',text:introduction,visibility:'Party Known',npcIds:[],decisions:[],discoveries:['Elda claims the blight affects Thornmere livestock.'],objectives:[],significance:'discovery',evidence:{source:'reply',excerpt:introduction.slice(0,190)}}});

test('one narrative request establishes a grounded NPC identity, portrait and significant Journal account, then recalls both after restart without duplication',async()=>{
 const f=await setup();try{
  const portrait=await f.image('Elderly human woman portrait');await f.image('Young human man portrait');
  const before=structuredClone(f.repo.get(f.id)!.session);let calls=0;
  await f.say('I investigate the woman at the altar.',async()=>{calls++;return{text:introduction,knowledge:metadata(),visual:{kind:'npc',subjectName:'Elda',imageId:portrait.id}};});
  assert.equal(calls,1);let s=f.repo.get(f.id)!.session;assert.equal(s.messages.at(-1)!.sceneImageId,portrait.id);
  const subject=s.messages.at(-1)!.visual!.subjectId;assert.ok(new SqliteMemoryRepository(f.repo).get(f.id,subject));
  assert.equal(new SqliteMemoryRepository(f.repo).get(f.id,subject)!.knowledgeKind,'claim');
  assert.equal(s.journal.length,1);assert.match(s.journal[0].text,/claims/);assert.equal(repeatedJournal(s.journal,metadata().journal,'W08'),true);
  assert.deepEqual(s.characters,before.characters);assert.deepEqual(s.campaign,before.campaign);assert.deepEqual(s.dice,before.dice);
  const reopen=new SqliteCampaignRepository(f.p.database,{readOnly:true});try{assert.equal(reopen.get(f.id)!.session.journal.length,1);assert.equal(visualContext(reopen,f.id,'Elda').entities[0].id,subject);}finally{reopen.close();}
  await f.say('Remind me what Elda told us.',async(raw:any)=>{calls++;assert.ok(JSON.stringify(raw).includes('broken stone bridge'));assert.equal(raw.livingWorld.entities.find((e:any)=>e.name==='Elda').id,subject);return{text:introduction,knowledge:metadata(),visual:{kind:'npc',subjectId:subject,imageId:portrait.id}};});
  s=f.repo.get(f.id)!.session;assert.equal(s.journal.length,1);assert.equal(s.messages.at(-1)!.sceneImageId,undefined);assert.equal(new SqliteMemoryRepository(f.repo).list(f.id).filter(m=>m.category==='NPC').length,1);
  const context=knowledgeContext(f.repo,f.id,'Where did Elda point Rose?');assert.match(JSON.stringify(context),/broken stone bridge/);
 }finally{f.close();}
});

test('unrelated and invented portraits are rejected, manual replacement/removal wins, and missing assets never prevent narration',async()=>{
 const f=await setup();try{
  const old=await f.image('Elderly human woman portrait'),young=await f.image('Young human man portrait'),manual=await f.image('Hand selected portrait');
  await f.say('Approach the ritual.',async()=>({text:introduction,knowledge:metadata(),visual:{kind:'npc',subjectName:'Elda',imageId:young.id}}));
  assert.equal(f.repo.get(f.id)!.session.messages.at(-1)!.sceneImageId,undefined);
  const entity=visualContext(f.repo,f.id,'Elda').entities.find(e=>e.name==='Elda')!;
  assert.equal(selectVisual(f.repo,f.id,introduction,{kind:'npc',subjectId:entity.id,imageId:'a'.repeat(64)}).status,'rejected');
  await f.say('Elda answers a direct question.',async()=>({text:'Elda points again to the stone bridge.',visual:{kind:'npc',subjectId:entity.id,imageId:old.id}}));
  const command=(imageId:string|null)=>({campaignId:f.id,actorId:f.actor,runId:f.run,operationId:randomUUID(),operation:'scene',reason:'Table GM explicitly selected this illustration.',imageId});
  await submitBatch(f.repo,command(manual.id),f.principal,f.file);
  await f.say('Elda speaks.',async()=>({text:'Elda remains beside her wards.',visual:{kind:'npc',subjectId:entity.id,imageId:old.id}}));
  assert.equal(f.repo.get(f.id)!.session.messages.at(-1)!.sceneImageId,undefined);
  await submitBatch(f.repo,command(null),f.principal,f.file);
  assert.equal(selectVisual(f.repo,f.id,'Elda speaks.',{kind:'npc',subjectId:entity.id,imageId:old.id}).status,'manual-override');
  unlinkSync(join(f.p.images,old.id+'.webp'));
  await f.say('Continue naturally.',async()=>({text:'The stream carries a scrap of cloth beneath the bank.'}));
  assert.match(f.repo.get(f.id)!.session.messages.at(-1)!.text,/scrap of cloth/);
 }finally{f.close();}
});

test('terrain follows actual hex state, unique sites need specific art, foreign assets stay out of candidates and discussions never relocate the party',async()=>{
 const f=await setup();try{
  const forest=await f.image('Dense dark forest trail','Terrain'),mountain=await f.image('Mountains peaks','Terrain'),altar=await f.image('Forest altar stone circle','Location');
  await f.say('Describe this place.',async()=>({text:'The forest floor is crossed by fresh tracks.'}));assert.equal(f.repo.get(f.id)!.session.messages.at(-1)!.sceneImageId,forest.id);
  await f.say('We discuss distant mountains.',async()=>({text:'The mountains remain a distant destination.',imageId:mountain.id}));assert.equal(f.repo.get(f.id)!.session.messages.at(-1)!.sceneImageId,undefined);
  const s=f.repo.get(f.id)!.session,siteId=randomUUID();s.locations=[...(s.locations??[]),{id:siteId,name:'Forest altar',type:'Ruins',hex:s.campaign.hex,status:'Discovered',notes:'A stone altar.',discoveredOn:s.campaign.date,quarter:s.campaign.quarter,updatedAt:new Date().toISOString()}];
  f.repo.db.exec('BEGIN');writeStationarySession(f.repo,f.id,s);f.repo.db.exec('COMMIT');
  assert.equal(selectVisual(f.repo,f.id,'We stand at the Forest altar.',{kind:'location',subjectId:siteId,imageId:forest.id,present:true}).status,'rejected');
  await f.say('Examine the altar.',async()=>({text:'The Forest altar bears a freshly cut ward.',visual:{kind:'location',subjectId:siteId,imageId:altar.id,present:true}}));assert.equal(f.repo.get(f.id)!.session.messages.at(-1)!.sceneImageId,altar.id);
  const foreign=new ImageLibrary(f.old.repo,f.old.p.images);const foreignAsset=await foreign.upload(f.old.id,{bytes:await sharp({create:{width:11,height:11,channels:3,background:'#110000'}}).png().toBuffer(),type:'image/png',name:'Dark forest forbidden asset'},'Terrain');assert.ok(!visualContext(f.repo,f.id,'forest').availableImages.some(a=>a.id===foreignAsset.id));
  assert.equal(f.repo.get(f.id)!.session.campaign.hex,'V09');
 }finally{f.close();}
});

test('routine dialogue, duplicate accounts, unsupported speculation and provider failure create no fictional Journal, while persistence failures preserve the response',async()=>{
 const f=await setup();try{
  await f.say('Listen to Elda.',async()=>({text:introduction,knowledge:metadata()}));
  await f.say('Continue the conversation.',async()=>({text:introduction,knowledge:{...metadata(),memories:[],journal:{...metadata().journal,title:'A differently titled account'}}}));
  assert.equal(f.repo.get(f.id)!.session.journal.length,1);
  await f.say('Hello.',async()=>({text:'Elda nods politely.'}));assert.equal(f.repo.get(f.id)!.session.journal.length,1);
  assert.equal(supportedAccount('The mystery is resolved in the southern palace with 900 dragons.',introduction),false);
  await f.say('Continue.',async()=>{throw Error('Controlled provider unavailable');});assert.equal(f.repo.get(f.id)!.session.journal.length,1);
  f.repo.db.exec("CREATE TRIGGER reject_knowledge_capture BEFORE INSERT ON phase7_knowledge_captures BEGIN SELECT RAISE(ABORT,'controlled capture failure');END");
  await f.say('Look at the bridge.',async()=>({text:'The broken bridge bears a fresh claw mark.',knowledge:{memories:[],journal:{...metadata().journal,title:'Bridge clue',text:'The broken bridge bears a fresh claw mark.',discoveries:['A fresh claw mark.'],evidence:{source:'reply',excerpt:'The broken bridge bears a fresh claw mark.'}}}}));
  const s=f.repo.get(f.id)!.session;assert.match(s.messages.at(-1)!.text,/fresh claw mark/);assert.equal(s.journal.length,1);
  const packet=JSON.parse(String(f.repo.db.prepare('SELECT packet_json FROM phase7_shared_batches ORDER BY rowid DESC LIMIT 1').get()!.packet_json));assert.equal(packet.knowledgeCapture.status,'failed');
 }finally{f.close();}
});

test('GM-only NPC intentions stay internal, labeled claims stay claims, and private metadata never becomes a caption or public candidate',async()=>{
 const f=await setup();try{
  const portrait=await f.image('Elderly human woman portrait');await f.image('Elda PRIVATE true identity portrait');
  await f.say('Meet Elda.',async()=>({text:introduction,knowledge:metadata()}));
  const entity=visualContext(f.repo,f.id,'Elda').entities.find(e=>e.name==='Elda')!;
  const store=new SqliteMemoryRepository(f.repo);
  const secret=store.propose(f.id,{title:'Elda concealed intentions',summary:'PRIVATE_ELDA_INTENTION: conceal the old family seal.',category:'NPC',knowledgeKind:'secret',visibility:'GM Only',importance:5,storyState:'active',characterIds:[],npcIds:[entity.id],hexIds:['V09'],faction:'',quest:''},null)!;
  store.review(f.id,secret.id,secret.revision,'approve','Isolated Table GM secret.');
  await f.say('Ask Elda about the bridge.',async(raw:any)=>{
    assert.match(JSON.stringify(raw.livingWorld.privateNPCContext),/PRIVATE_ELDA_INTENTION/);
    assert.ok(!JSON.stringify(raw.availableImages).includes('PRIVATE'));
    assert.ok(!JSON.stringify(raw.livingWorld.entities).includes('PRIVATE_ELDA_INTENTION'));
    return{text:'Elda points Rose to the broken bridge. She does not claim to know the source of the blight.'};
  });
  const s=f.repo.get(f.id)!.session;assert.ok(!JSON.stringify(s.messages).includes('PRIVATE_ELDA_INTENTION'));assert.ok(!JSON.stringify(s.journal).includes('PRIVATE_ELDA_INTENTION'));assert.equal(s.messages.find(m=>m.sceneImageId===portrait.id)!.visual!.label,'Elda');
 }finally{f.close();}
});

test('an unavailable image lookup is optional and cannot discard successful narration',async()=>{
 const f=await setup();try{
  f.repo.db.exec('ALTER TABLE campaign_images RENAME TO temporarily_unavailable_images');
  await f.say('Observe the fresh tracks.',async(raw:any)=>{assert.deepEqual(raw.availableImages,[]);return{text:'A broken branch points toward a narrow trail.'};});
  assert.match(f.repo.get(f.id)!.session.messages.at(-1)!.text,/narrow trail/);
  assert.equal(f.repo.get(f.id)!.session.messages.at(-1)!.sceneImageId,undefined);
  f.repo.db.exec('ALTER TABLE temporarily_unavailable_images RENAME TO campaign_images');
 }finally{f.close();}
});

test('legacy manual scene choices remain authoritative and a new NPC can receive an explicit manual portrait without an automatic match',async()=>{
 const f=await setup();try{
  const chosen=await f.image('Portrait chosen by the Table GM');
  await f.say('Meet Elda.',async()=>({text:introduction,knowledge:metadata()}));
  const entity=visualContext(f.repo,f.id,'Elda').entities.find(e=>e.name==='Elda')!;
  const s=f.repo.get(f.id)!.session;s.messages.push({id:randomUUID(),role:'gm',author:'Scene',text:'An existing manual scene selection.',sceneImageId:chosen.id});
  f.repo.db.exec('BEGIN');writeStationarySession(f.repo,f.id,s);f.repo.db.exec('COMMIT');
  assert.equal(selectVisual(f.repo,f.id,'Elda speaks.').status,'manual-override');
  await submitBatch(f.repo,{campaignId:f.id,actorId:f.actor,runId:f.run,operationId:randomUUID(),operation:'scene',reason:'Table GM chooses the foreground NPC portrait.',imageId:chosen.id},f.principal,f.file);
  const assigned=f.repo.get(f.id)!.session.messages.findLast(m=>m.visual?.origin==='manual')!;assert.equal(assigned.visual!.subjectId,entity.id);assert.equal(assigned.visual!.kind,'npc');
 }finally{f.close();}
});

test('an existing NPC ID remains the visual identity when a later interaction has a differently titled memory',async()=>{
 const f=await setup();try{
  const portrait=await f.image('Older human woman portrait');
  await f.say('Meet Elda.',async()=>({text:introduction,knowledge:metadata()}));
  const entity=visualContext(f.repo,f.id,'Elda').entities.find(e=>e.name==='Elda')!;
  const text='Elda trusts Rose enough to describe the broken bridge. She still does not know the blight source.';
  await f.say('We reassure Elda.',async()=>({text,knowledge:{memories:[{...metadata().memories[0],title:'A new interaction with Elda',summary:text,npcIds:[entity.id],evidence:{source:'reply',excerpt:text}}]}}));
  const entities=visualContext(f.repo,f.id,'Elda').entities.filter(e=>e.kind==='npc');assert.equal(entities.length,1);assert.equal(entities[0].id,entity.id);
  assert.equal(f.repo.get(f.id)!.session.messages.find(m=>m.sceneImageId===portrait.id)!.visual!.subjectId,entity.id);
 }finally{f.close();}
});
