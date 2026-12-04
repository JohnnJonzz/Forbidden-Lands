import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { worldFixture } from './world-initialization-fixture';
import { initializeWorld, worldIntent, worldContext } from '../src/server/gameplay/world-initialization';
import { sharedConverse } from '../src/server/gameplay/shared-play';
import { SqliteMapStore } from '../src/server/map/store';
import { SqliteCampaignRepository } from '../src/server/sqlite';
import { SqliteMemoryRepository } from '../src/server/ai/memory';
const prompt='Can you start us on a new adventure, at a random village?';

test('only explicit routine world requests become application actions; proposals, quotes and ordinary play remain conversation',()=>{
  for(const text of [prompt,'Start us at an existing village called Oakwatch.','Start us in random wilderness.','Introduce a new village without moving the party.']) assert.ok(worldIntent(text),text);
  for(const text of ['What would happen if we started at a random village?','"Start us at a random village" is an example.','Do not start us at a random village.','Later, start us at a village.','We walk toward the village.','Tell us about a village.','Describe the Dark Forest.','If you can, start us at a village.']) assert.equal(worldIntent(text),null,text);
});

test('the exact conversation commits an original-table village and placement before one narrator call, remembers its NPC, replays and survives restart',async()=>{
  const f=await worldFixture();
  try {
    const before=structuredClone(f.repo.get(f.id)!.session), command=f.command(prompt);
    let calls=0, packet:any;
    const result=await sharedConverse(f.repo,command,f.principal,f.file,async(ctx)=>{
      calls++;packet=ctx as any;
      const transition=packet.worldTransition;
      assert.equal(transition.status,'committed');assert.equal(transition.moved,true);
      assert.equal(f.repo.get(f.id)!.session.campaign.hex,transition.destination.hex);
      assert.equal(packet.clock.hex,transition.destination.hex);
      const foundations=JSON.parse(packet.worldState.privateSettlementFoundations[0].summary);
      assert.equal(foundations.generation.results.length,4);assert.equal(foundations.generation.missing,null);
      assert.ok(foundations.generation.results.every((r:any)=>r.source.page>0&&r.dice.length>0));
      const npc=foundations.inhabitants[0];
      return {text:`At ${transition.location.name}, ${npc.name} grips the bell rope: someone is barricading the storehouse while an accusation spreads through the crowd. Will you hear the witness or approach the locked door?`};
    });
    assert.equal(calls,1);assert.match(result.text,/storehouse/);
    const s=f.repo.get(f.id)!.session, village=s.locations!.find(l=>l.id===packet.worldTransition.locationId)!;
    assert.ok(new SqliteMapStore(f.repo).lookup(village.hex));assert.equal(village.status,'Visited');assert.equal(s.campaign.location,village.name);
    assert.notEqual(s.campaign.hex,before.campaign.hex);assert.equal(result.view.clock.hex,village.hex);
    assert.deepEqual(s.characters,before.characters);assert.deepEqual(s.journal,before.journal);assert.deepEqual(s.dice,before.dice);
    assert.equal(s.campaign.date,before.campaign.date);assert.equal(s.campaign.quarter,before.campaign.quarter);assert.deepEqual(s.calendarState,before.calendarState);assert.deepEqual(s.campsites,before.campsites);
    const publicMemories=new SqliteMemoryRepository(f.repo).list(f.id,false);assert.ok(publicMemories.every(m=>m.provenance?.generatedBy!=='phase73-world'));
    const map=new SqliteMapStore(f.repo).publicMap(f.id);assert.ok(map.locations!.some(l=>l.id===village.id));
    const replay=await sharedConverse(f.repo,command,f.principal,f.file,async()=>{throw Error('Retry called the provider');});
    assert.equal(replay.text,result.text);assert.equal(f.repo.get(f.id)!.session.locations!.length,s.locations!.length);
    const reopened=new SqliteCampaignRepository(f.p.database,{readOnly:true});
    try{assert.equal(reopened.get(f.id)!.session.campaign.hex,village.hex);assert.equal(worldContext(reopened,f.id,'').establishedLocations[0].id,village.id);}finally{reopened.close();}
    const npc=JSON.parse(packet.worldState.privateSettlementFoundations[0].summary).inhabitants[0];
    await sharedConverse(f.repo,f.command(`I ask ${npc.name} what happened at the bell.`),f.principal,f.file,async(ctx)=>{
      calls++;const follow=ctx as any;assert.equal(follow.worldTransition,null);assert.equal(follow.clock.hex,village.hex);
      assert.match(JSON.stringify(follow.worldState),new RegExp(npc.name));assert.ok(follow.conversation.some((m:any)=>m.text.includes('storehouse')));
      return {text:`${npc.name} looks back at the bell and points toward the storehouse, unwilling to accuse anyone within earshot.`};
    });
    assert.equal(calls,2);
    initializeWorld(f.repo,f.command('Start us in random wilderness.'),f.principal,f.file,()=>1);
    assert.match(JSON.stringify(worldContext(f.repo,f.id,`Who is ${npc.name}?`)),new RegExp(npc.name));
    assert.equal(f.repo.db.prepare("SELECT COUNT(*) n FROM phase72_audit WHERE operation='world-initialization'").get()!.n,2);
    assert.equal(f.repo.db.prepare('SELECT COUNT(*) n FROM phase7_activities').get()!.n,0);
  }finally{f.close();}
});

test('existing-village starts reuse identity, wilderness uses real land, and introducing a village never relocates or reveals it',async()=>{
  const f=await worldFixture();
  try{
    const first=initializeWorld(f.repo,f.command('Introduce a new village without moving the party.'),f.principal,f.file,()=>1)!;
    assert.equal(first.moved,false);assert.equal(first.location.status,'Rumored');assert.equal(f.repo.get(f.id)!.session.campaign.hex,'V09');
    assert.equal(f.repo.get(f.id)!.session.exploration,undefined);
    const name=first.location.name, id=first.locationId;
    const existing=initializeWorld(f.repo,f.command(`Start us at an existing village called ${name}.`),f.principal,f.file,()=>1)!;
    assert.equal(existing.locationId,id);assert.equal(existing.created,false);assert.equal(f.repo.get(f.id)!.session.locations!.length,1);
    const count=f.repo.get(f.id)!.session.locations!.length;
    const wild=initializeWorld(f.repo,f.command('Start us in random wilderness.'),f.principal,f.file,()=>1)!;
    assert.equal(wild.locationId,null);assert.notEqual(wild.destination.hex,'Z09');assert.equal(f.repo.get(f.id)!.session.locations!.length,count);
    const named=initializeWorld(f.repo,f.command('Start us at an existing village called Oakwatch.'),f.principal,f.file,()=>1)!;
    assert.equal(named.location.name,'Oakwatch');assert.equal(named.destination.hex,'X09');
  }finally{f.close();}
});

test('unauthorized, stale, missing-source and transaction failures cannot create a village or call a success narrator',async()=>{
  const f=await worldFixture();
  try{
    const before=structuredClone(f.repo.get(f.id)!.session), command=f.command(prompt);
    const player={playerId:'reader',grants:[{campaignId:f.id,characterIds:[f.actor]}]};
    let calls=0;
    await assert.rejects(sharedConverse(f.repo,command,player,f.file,async()=>{calls++;return{text:'False arrival'};}),/Table GM/);
    assert.equal(calls,0);assert.equal(f.repo.get(f.id)!.session.campaign.hex,before.campaign.hex);assert.deepEqual(f.repo.get(f.id)!.session.locations,before.locations);
    assert.throws(()=>initializeWorld(f.repo,{...command,operationId:randomUUID(),runId:randomUUID()},f.principal,f.file),/run/i);
    f.repo.db.exec("UPDATE source_documents SET status='Failed' WHERE title='Forbidden Lands Gamemasters Guide'");
    assert.throws(()=>initializeWorld(f.repo,f.command(prompt),f.principal,f.file),/original Gamemaster/);
    assert.deepEqual(f.repo.get(f.id)!.session.locations,before.locations);
    f.repo.db.exec("UPDATE source_documents SET status='Indexed' WHERE title='Forbidden Lands Gamemasters Guide'");
    f.repo.db.exec("CREATE TRIGGER reject_world_audit BEFORE INSERT ON phase72_audit BEGIN SELECT RAISE(ABORT,'isolated audit write failure');END");
    assert.throws(()=>initializeWorld(f.repo,f.command(prompt),f.principal,f.file),/isolated audit/);
    assert.deepEqual(f.repo.get(f.id)!.session.locations,before.locations);
    assert.equal(f.repo.db.prepare("SELECT COUNT(*) n FROM campaign_memories WHERE json_extract(data,'$.provenance.generatedBy')='phase73-world'").get()!.n,0);
  }finally{f.close();}
});

test('provider failure reports already committed placement honestly without duplicating or silently narrating success',async()=>{
  const f=await worldFixture();
  try{
    const command=f.command(prompt);
    const result=await sharedConverse(f.repo,command,f.principal,f.file,async()=>{throw Error('Controlled provider unavailable');});
    assert.equal(result.status,'provider_error');assert.equal(result.worldTransition.status,'committed');assert.match(result.text,/Adventure established at/);assert.match(result.text,/Narration failed/);assert.equal(result.providerError.message,result.text);
    const s=f.repo.get(f.id)!.session;assert.equal(s.locations!.length,1);assert.notEqual(s.campaign.hex,'V09');
    const again=await sharedConverse(f.repo,command,f.principal,f.file,async()=>{throw Error('must not retry');});assert.equal(again.text,result.text);
    assert.equal(f.repo.get(f.id)!.session.locations!.length,1);
  }finally{f.close();}
});

test('concurrent retries share one creation and one model call, and a later unrelated scene change still invalidates narration',async()=>{
  const f=await worldFixture();
  try{
    const command=f.command(prompt);
    let release!:()=>void, entered!:()=>void, calls=0;
    const gate=new Promise<void>(r=>release=r), ready=new Promise<void>(r=>entered=r);
    const first=sharedConverse(f.repo,command,f.principal,f.file,async()=>{calls++;entered();await gate;return{text:'The established village faces a concrete dispute at its gate.'};});
    await ready;
    const repeated=await sharedConverse(f.repo,command,f.principal,f.file,async()=>{throw Error('duplicate model call');});
    assert.equal(repeated.pending,true);assert.equal(f.repo.get(f.id)!.session.locations!.length,1);
    release();await first;assert.equal(calls,1);
    const later=f.command('Describe the current gate.');
    await assert.rejects(sharedConverse(f.repo,later,f.principal,f.file,async()=>{
      const s=f.repo.get(f.id)!.session;s.campaign.hex='Y08';s.campaign.location='External audited controller correction';
      const {writeStationarySession}=await import('../src/server/gameplay/completion');
      f.repo.db.exec('BEGIN');writeStationarySession(f.repo,f.id,s);f.repo.db.exec('COMMIT');
      return{text:'LATE_FALSE_ARRIVAL'};
    }),/scene changed/);
    assert.ok(!f.repo.get(f.id)!.session.messages.some(m=>m.text==='LATE_FALSE_ARRIVAL'));
  }finally{f.close();}
});
