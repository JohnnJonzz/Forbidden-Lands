import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { encounterFixture } from './fixtures/encounter-director';
import { state } from './conversational-journey-fixture';
import { considerEncounter, encounterTravel, type TravelOpportunity } from '../src/server/gameplay/encounters/director';
import { encounterHistory, saveEncounter, encounterPolicy, defaultPolicy } from '../src/server/gameplay/encounters/store';
import { encounterContext, encounterConnections } from '../src/server/gameplay/encounters/context';
import { readAloud, encounterSelection, encounterPrivateNotes } from '../src/server/gameplay/encounters/sources';
import { writeStationarySession } from '../src/server/gameplay/completion';
import { sharedConverse } from '../src/server/gameplay/shared-play';
import { SqliteMemoryRepository } from '../src/server/ai/memory';
import { encounterCommand } from '../src/server/gameplay/encounters/commands';
import { SqliteCampaignRepository } from '../src/server/sqlite';
import { saveCombat } from '../src/server/combat/store';
type F=Awaited<ReturnType<typeof encounterFixture>>;
function transaction<T>(f:F,cb:()=>T){f.repo.db.exec('BEGIN IMMEDIATE');try{const r=cb();f.repo.db.exec('COMMIT');return r;}catch(e){f.repo.db.exec('ROLLBACK');throw e;}}
function save(f:F,s=state(f)){transaction(f,()=>writeStationarySession(f.repo,f.id,s));}
function draw(f:F,faces=[5,2],key=randomUUID(),j?:TravelOpportunity){if(j&&encounterHistory(f.repo,f.id).some(r=>r.kind==='hike'&&r.date===j!.before.date&&r.quarter===j!.before.quarter)){later(f);j={...j,before:{...j.before,date:state(f).campaign.date,quarter:state(f).campaign.quarter}};}let n=0;return transaction(f,()=>considerEncounter(f.repo,f.id,key,j?'hike':'stationary',structuredClone(state(f)),state(f),j,()=>faces[n++%faces.length]));}
function policy(f:F,patch:any){f.repo.db.prepare('INSERT INTO application_meta VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('encounter-policy:'+f.id,JSON.stringify({...defaultPolicy,...patch}));}
function later(f:F,n=1){const s=state(f);s.calendarState!.elapsedQuarters+=n; // fixture clock/period advances, never live data
 if(n>=4){const {resolveNamedDate}=require('../src/lib/calendar');s.campaign.date=resolveNamedDate(s.campaign.date,s.environment?.calendar,Math.floor(n/4))!;}
 const qs=['Morning','Day','Evening','Night'] as const;s.campaign.quarter=qs[(qs.indexOf(s.campaign.quarter)+n)%4];save(f,s);}
function travel(f:F){const s=state(f);return{id:randomUUID(),before:{date:s.campaign.date,quarter:s.campaign.quarter,hex:'V07'},entered:[s.campaign.hex],route:[s.campaign.hex],allowance:1,status:'complete'} as TravelOpportunity;}
function memory(f:F,title:string,summary:string,category:any='NPC',kind:any='fact',hexes:string[]=['V09'],visibility:any='Party Known'){
 const store=new SqliteMemoryRepository(f.repo),s=state(f),messageId=randomUUID();s.messages.push({id:messageId,role:'gm',provider:'mock',author:'GM',text:summary});save(f,s);
 const m=store.propose(f.id,{title,summary,category,knowledgeKind:kind,hexIds:hexes,visibility,importance:4,characterIds:[],npcIds:[],faction:'',quest:'',storyState:'active'},{kind:'chat',id:messageId})!;store.review(f.id,m.id,m.revision,'approve','Controlled established campaign record.');return store.get(f.id,m.id)!;
}
test('original indexed Guide terrain lookup preserves actual D66, entry number, source hash, public opening and no combat/character effects',async()=>{
 const f=await encounterFixture();try{const before=structuredClone(state(f)),combat=f.repo.db.prepare('SELECT count(*) n FROM combat_encounters').get()!.n;
 const r=draw(f,[5,2]);assert.equal(r.status,'selected');assert.equal(r.draws[0].d66,52);assert.equal(r.entryNumber,6);assert.equal(encounterSelection(f.repo,f.id,'Forest',[5,2]).entryNumber,6);assert.equal(encounterSelection(f.repo,f.id,'Plains',[5,2]).entryNumber,7);assert.equal(r.opening,readAloud(f.repo,f.id,6));assert.match(r.source!.sha256,/^[a-f0-9]{64}$/);assert.ok(r.source!.frequencyChunkId);assert.equal(r.repeatability,'unique-house-rule');assert.deepEqual(state(f),before);assert.equal(f.repo.db.prepare('SELECT count(*) n FROM combat_encounters').get()!.n,combat);
 const restored=new SqliteCampaignRepository(f.p.database,{readOnly:true});try{assert.deepEqual(encounterHistory(restored,f.id),[r]);}finally{restored.close();}
 }finally{f.close();}
});
test('ordinary conversation and map/weather reads cannot draw; one partial/two-hex quarter shares its original receipt',async()=>{
 const f=await encounterFixture('Plains');try{await f.say('Describe the forest and weather.',async()=>({text:'The current landscape remains as recorded.'}));encounterContext(f.repo,f.id);assert.equal(encounterHistory(f.repo,f.id).length,0);
 const before=structuredClone(state(f)),after=structuredClone(before);after.campaign.hex='V07';const j={...travel(f),id:randomUUID(),before:{date:before.campaign.date,quarter:before.campaign.quarter,hex:before.campaign.hex},route:['V07','V05'],entered:['V07'],status:'waiting',allowance:2};let calls=0;
 const r=transaction(f,()=>encounterTravel(f.repo,f.id,randomUUID(),before,after,j,()=>{calls++;return 1;}))!;assert.equal(r.hex,'V07');assert.equal(r.entryNumber,0);assert.equal(calls,2);
 const end=structuredClone(after);end.campaign.hex='V05';const again=transaction(f,()=>encounterTravel(f.repo,f.id,randomUUID(),after,end,{...j,entered:['V07','V05'],status:'complete'},()=>{throw Error('duplicate check');}));assert.equal(again!.id,r.id);assert.equal(encounterHistory(f.repo,f.id).length,1);
 }finally{f.close();}
});
test('a source zero is never turned positive; repeated unique draws retain originals and bounded alternatives with no infinite reroll',async()=>{
 const f=await encounterFixture();try{const r=draw(f,[1,1]);assert.equal(r.status,'none');assert.equal(r.draws.length,1);assert.equal(r.draws[0].d66,11);
 const old=draw(f,[5,2],randomUUID(),travel(f));old.status='resolved';saveEncounter(f.repo,old);
 const repeat=draw(f,[5,2,1,1],randomUUID(),travel(f));assert.equal(repeat.status,'none');assert.equal(repeat.draws.length,2);assert.equal(repeat.draws[0].entryNumber,6);assert.equal(repeat.draws[0].accepted,false);assert.equal(repeat.draws[1].d66,11);
 const exhausted=draw(f,[5,2],randomUUID(),travel(f));assert.equal(exhausted.status,'repeat-deferred');assert.equal(exhausted.draws.length,3);assert.equal(exhausted.entryNumber,undefined);
 }finally{f.close();}
});
test('repeatable entries avoid immediate duplication; configured recurring entries retain public NPC continuity',async()=>{
 const f=await encounterFixture();try{policy(f,{repeatable:[6]});const old=draw(f,[5,2],randomUUID(),travel(f));old.status='resolved';const npc=memory(f,'Orin','Orin is a traveler known to the party.');old.presentedAt=new Date().toISOString();old.memoryIds=[npc.id];saveEncounter(f.repo,old);
 const repeat=draw(f,[5,2,1,1],randomUUID(),travel(f));assert.equal(repeat.draws[0].accepted,false);
 later(f,4);const expired=draw(f,[5,2],randomUUID(),travel(f));assert.equal(expired.status,'selected');expired.status='resolved';saveEncounter(f.repo,expired);
 policy(f,{recurring:[6]});const recurring=draw(f,[5,2],randomUUID(),travel(f));assert.equal(recurring.repeatability,'recurring-house-rule');assert.equal(encounterContext(f.repo,f.id).recurringPeople[0].id,npc.id);
 }finally{f.close();}
});
test('only real mapped approach/arrival earns site priority; intentions, unlocated rumors and hidden sites do not manufacture proximity',async()=>{
 const f=await encounterFixture();try{const s=state(f),site={id:randomUUID(),name:"Amber's Peak",hex:'V07',type:'Castle' as const,status:'Discovered' as const,notes:'Known site.',discoveredOn:s.campaign.date,quarter:s.campaign.quarter,updatedAt:new Date().toISOString()};s.locations=[site];save(f,s);
 const j={...travel(f),destination:'V07',route:['V09','V07'],entered:['V09'],allowance:2,status:'waiting'};
 const approach=draw(f,[6,6],randomUUID(),j);assert.equal(approach.pacing.state,'destination-approach');assert.equal(approach.draws.length,0);
 const repeated=draw(f,[1,1],randomUUID(),{...j,id:randomUUID()});assert.notEqual(repeated.pacing.state,'destination-approach');assert.equal(repeated.draws.length,1);
 const far=draw(f,[1,1],randomUUID(),{...j,id:randomUUID(),destination:'V03',route:['V09','V07','V05','V03'],allowance:2});assert.equal(far.draws.length,1);
 memory(f,'Unlocated henge','Elda claims an ancient henge lies somewhere north.','Rumor','rumor',[]);const context=encounterConnections(f.repo,f.id,'henge');assert.ok(context.leads.some(l=>l.title==='Unlocated henge'&&l.hexes.length===0));
 const arrived=state(f);arrived.campaign.hex='V07';save(f,arrived);const a=draw(f,[6,6],randomUUID(),travel(f));assert.equal(a.pacing.state,'site-arrival');assert.equal(a.pacing.houseRule,false);assert.equal(a.draws.length,0);const stationary=draw(f,[6,6]);assert.equal(stationary.pacing.state,'site-content');assert.equal(stationary.pacing.houseRule,true);
 }finally{f.close();}
});
test('presented source opening is atomic with accepted reply; provider failure preserves selection and a later normal turn resumes without reroll',async()=>{
 const f=await encounterFixture();try{const selected=draw(f,[5,2]);let calls=0;const bad=await f.say('Continue the scene.',async()=>{calls++;throw Error('Controlled unavailable narrator');});assert.equal(bad.status,'provider_error');assert.equal(encounterHistory(f.repo,f.id)[0].status,'selected');assert.ok(!state(f).messages.some(m=>m.text.includes(selected.opening!)));
 const good=await f.say('Please continue.',async(raw:any)=>{calls++;assert.equal(raw.encounter.needsPresentation,true);assert.ok(!JSON.stringify(raw.encounter).includes(selected.source!.tableId));return{text:'You may observe from here or decide how to approach.'};});assert.equal(good.status,'planned');assert.ok(good.text.includes(selected.opening!));const saved=encounterHistory(f.repo,f.id)[0];assert.equal(saved.status,'presented');assert.ok(saved.presentedAt&&saved.messageId);assert.equal(saved.draws.length,1);assert.equal(calls,2);
 const b=draw(f,[6,6],randomUUID(),travel(f));assert.equal(b.pacing.state,'active-danger');assert.equal(b.draws.length,0);
 }finally{f.close();}
});
test('bounded breathing room counts a real completed combat and ends; pursuing threats and committed mishaps are not erased',async()=>{
 const f=await encounterFixture();try{const combat:any={id:randomUUID(),campaignId:f.id,status:'active',revision:1,sceneHex:'V09',combatants:[]};saveCombat(f.repo,combat);combat.status='ended';saveCombat(f.repo,combat);assert.equal(combat.pacingClock.elapsedQuarters,state(f).calendarState!.elapsedQuarters);
 const quiet=draw(f,[6,6],randomUUID(),travel(f));assert.equal(quiet.pacing.state,'breathing-room');assert.equal(quiet.draws.length,0);later(f);const resumed=draw(f,[1,1],randomUUID(),travel(f));assert.equal(resumed.status,'none');assert.equal(resumed.draws.length,1);
 memory(f,'Pursuing bandits','Bandits are pursuing the party.','Significant Event');const danger=draw(f,[6,6],randomUUID(),travel(f));assert.equal(danger.pacing.state,'active-danger');assert.ok(danger.pacing.reason.includes('pursuing'));
 }finally{f.close();}
});
test('source unavailable is not a fabricated negative check, and GM policy/resolution commands are authorized and audited',async()=>{
 const {setup}=await import('./conversational-journey-fixture');const f=await setup();try{const r=draw(f,[6,6]);assert.equal(r.status,'source-unavailable');assert.equal(r.draws.length,0);
 const c={campaignId:f.id,actorId:f.actor,operationId:randomUUID(),revision:f.repo.get(f.id)!.revision,operation:'configure',policy:{...defaultPolicy,breathingQuarters:0,approachPriority:false},reason:'Table GM chooses the explicit pacing house policy.'};assert.throws(()=>encounterCommand(f.repo,c,{...f.principal,mode:undefined,playerId:'ordinary'}),/Table GM/);encounterCommand(f.repo,c,f.principal);assert.equal(encounterCommand(f.repo,c,f.principal).replayed,true);assert.equal(encounterPolicy(f.repo,f.id).breathingQuarters,0);
 }finally{f.close();}
});
test('real committed hiking hook uses actual terrain, once, even with successful saved Scouting; accepted source opening is shown through the real conversation path',async()=>{
 const f=await encounterFixture();try{const {encounterDie}=await import('../src/server/gameplay/encounters/store');let id:string;for(;;){id=randomUUID();const die=encounterDie(f.id,'hike:'+id,String(f.repo.db.prepare("SELECT value FROM application_meta WHERE key='encounter_entropy_v1'").get()!.value));if(die(6)===5&&die(6)===3)break;}
 const c={...f.command(`The party travels north. ${f.leader.name} leads the way and ${f.watch.name} keeps watch.`),operationId:id};let calls=0;
 await sharedConverse(f.repo,c,f.principal,f.file,async()=>{calls++;return{text:'The party prepares to hike.'};});assert.equal(encounterHistory(f.repo,f.id).length,0);
 const navigation=f.roll(),scouting=f.roll('Scouting',f.watch.id);const before=structuredClone(state(f));
 const r=await f.say(`[Saved roll: ${navigation}] [Saved roll: ${scouting}]`,async(raw:any)=>{calls++;assert.equal(raw.encounter.selected,true);assert.ok(raw.encounter.watch.successes>0);assert.equal(raw.mapContext.current.coordinate,'V07');return{text:'The scene leaves you a choice: observe, approach or keep your distance.'};});
 const history=encounterHistory(f.repo,f.id);assert.equal(history.length,1);assert.equal(history[0].entryNumber,7);assert.equal(history[0].draws[0].d66,53);assert.equal(history[0].hex,'V07');assert.equal(history[0].terrain,'Forest');assert.equal(history[0].status,'presented');assert.equal(history[0].presentationScene!.quarter,'Morning');assert.ok(r.text.includes(history[0].opening!));assert.equal(calls,2);const second=f.roll();await f.say(`[Saved roll: ${second}]`,async()=>({text:'The recorded hiking quarter ends at the actual next hex.'}));assert.equal(state(f).campaign.hex,'V05');assert.equal(state(f).campaign.quarter,'Day');assert.equal(encounterHistory(f.repo,f.id).length,1);assert.equal(encounterHistory(f.repo,f.id)[0].id,history[0].id);assert.deepEqual(state(f).characters,before.characters);assert.equal(f.repo.db.prepare('SELECT count(*) n FROM combat_encounters').get()!.n,0);
 }finally{f.close();}
});
test('slaver scenario connections distinguish public mapped placement, published existence, local faction and unlocated rumor; hidden sites are excluded',async()=>{
 const f=await encounterFixture();try{const beforeDocs=f.repo.db.prepare('SELECT id,sha256,status,visibility,revision FROM source_documents ORDER BY id').all();
 const unplaced=encounterConnections(f.repo,f.id,'slavers');assert.ok(!unplaced.sites.some(s=>s.name==='The Hollows'));assert.equal(unplaced.sites.length,0);
 const s=state(f);s.locations=[{id:randomUUID(),name:'The Hollows',hex:'V07',type:'Village',status:'Discovered',notes:'Publicly placed village; no hidden source details.',discoveredOn:s.campaign.date,quarter:s.campaign.quarter,updatedAt:new Date().toISOString()}];save(f,s);const h=f.store.lookup('V07')!;h.printedFeatures=['The Hollows'];f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(h),'V07');
 memory(f,'Hidden Spire','A private site secret is recorded here.','Location','secret',['V05'],'GM Only');memory(f,'Unlocated henge','Elda claims an ancient henge lies somewhere north.','Rumor','rumor',[]);memory(f,'Mire Guild','The Mire Guild is established around this forest.','Faction','fact',['V09']);
 const r=draw(f,[5,3]);assert.equal(r.entryNumber,7);const context=encounterContext(f.repo,f.id);const site=context.connections!.sites.find(s=>s.name==='The Hollows')!;assert.ok(site.publishedNameSupported);assert.equal(site.mapRecordSupportsName,true);assert.equal(site.status,'Discovered');assert.ok(context.connections!.relationships.some(m=>m.title==='Mire Guild'));assert.ok(context.connections!.leads.some(m=>m.title==='Unlocated henge'&&m.hexes.length===0));assert.ok(!JSON.stringify(context).includes('Hidden Spire'));assert.ok(Buffer.byteLength(JSON.stringify(context.connections))<=10*1024);assert.equal(r.entryNumber,7);assert.equal(r.draws[0].d66,53);
 assert.deepEqual(f.repo.db.prepare('SELECT id,sha256,status,visibility,revision FROM source_documents ORDER BY id').all(),beforeDocs);
 const {SourcebookLibrary}=await import('../src/server/sourcebooks/library');assert.equal(new SourcebookLibrary(f.repo).search({campaignId:f.id,query:'The Hollows'},'player',20).filter(d=>/Gamemasters Guide/i.test(d.title)).length,0);
 }finally{f.close();}
});
test('accepted encounter relationships use existing canonical memory with claim provenance and reuse the same record on later narration',async()=>{
 const f=await encounterFixture();try{draw(f,[5,3]);const text='One of the people says, "Our company buys supplies in Thornmere."';const metadata={memories:[{title:'Travelers and Thornmere',summary:text,category:'Relationship' as const,knowledgeKind:'fact' as const,importance:4,characterIds:[],npcIds:[],significance:'relationship' as const,evidence:{source:'reply' as const,excerpt:text}}]};
 await f.say('We ask where they buy their supplies.',async()=>({text,knowledge:metadata}));const store=new SqliteMemoryRepository(f.repo),m=store.list(f.id,false).find(m=>m.title==='Travelers and Thornmere')!;assert.equal(m.knowledgeKind,'claim');assert.equal(m.status,'approved');assert.ok(encounterHistory(f.repo,f.id)[0].memoryIds!.includes(m.id));
 await f.say('Recall the travelers supply claim.',async(raw:any)=>{assert.ok(raw.encounter.connections.relationships.some((r:any)=>r.id===m.id&&r.knowledgeKind==='claim'));return{text:'Their account remains a claim, not independent proof of trade or a map location.',knowledge:metadata};});assert.equal(store.list(f.id,false).filter(m=>m.title==='Travelers and Thornmere').length,1);assert.equal(store.list(f.id,false).find(existing=>existing.id===m.id)!.status,'approved');
 }finally{f.close();}
});
test('a naturally negotiated public scene can record its outcome without combat, while attempted avoidance without its real procedure is not auto-resolved',async()=>{
 const f=await encounterFixture();try{const r=draw(f,[5,5]);assert.equal(r.entryNumber,8);await f.say('Continue the scene.',async()=>({text:'You can decide how to answer.'}));
 await f.say('We evade the encounter.',async()=>({text:'You consider a path away without committing any movement.',encounterOutcome:{kind:'avoided',summary:'An attempted evasion.',excerpt:'You consider a path away without committing any movement.'}}));assert.equal(encounterHistory(f.repo,f.id)[0].status,'presented');
 const before=structuredClone(state(f));await f.say('We speak to him and negotiate.',async()=>({text:'The orc accepts a truce and lets you pass.',encounterOutcome:{kind:'negotiated',summary:'A truce permits the party to pass.',excerpt:'The orc accepts a truce and lets you pass.'}}));const after=encounterHistory(f.repo,f.id)[0];assert.equal(after.status,'resolved');assert.equal(after.outcome!.kind,'negotiated');assert.equal(after.entryIdentity,r.entryIdentity);assert.deepEqual(after.draws,r.draws);assert.deepEqual(state(f).characters,before.characters);assert.deepEqual(state(f).campaign,before.campaign);assert.equal(f.repo.db.prepare('SELECT count(*) n FROM combat_encounters').get()!.n,0);
 }finally{f.close();}
});
test('unpresented selected events stay at their original hex on committed departure; no future teleport or automatic combat is created',async()=>{
 const f=await encounterFixture();try{const r=draw(f,[5,3]),before=structuredClone(state(f)),after=structuredClone(before);after.campaign.hex='V07';const j={...travel(f),before:{date:before.campaign.date,quarter:before.campaign.quarter,hex:'V09'},entered:['V07'],route:['V07'],status:'waiting'};
 transaction(f,()=>{writeStationarySession(f.repo,f.id,after);encounterTravel(f.repo,f.id,randomUUID(),before,after,j,()=>1);});const saved=encounterHistory(f.repo,f.id).find(h=>h.id===r.id)!;assert.equal(saved.status,'deferred');assert.equal(saved.hex,'V09');assert.equal(saved.presentedAt,undefined);assert.equal(saved.opening,r.opening);assert.equal(encounterContext(f.repo,f.id).opening,null);assert.equal(f.repo.db.prepare('SELECT count(*) n FROM combat_encounters').get()!.n,0);
 }finally{f.close();}
});
test('a rejected provider fabrication never marks the saved source encounter presented or captures its invented Journal',async()=>{
 const f=await encounterFixture();try{const r=draw(f,[5,3]),journal=structuredClone(state(f).journal);const result=await f.say('Describe the scene.',async()=>({text:'I rolled a D66 and got a completely harmless encounter table result.'}));assert.equal(result.status,'provider_error');assert.equal(encounterHistory(f.repo,f.id).find(h=>h.id===r.id)!.status,'selected');assert.deepEqual(state(f).journal,journal);assert.ok(!state(f).messages.some(m=>m.provider!=='application'&&m.text.includes('I rolled a D66')));
 }finally{f.close();}
});

test('private original motives remain separate from public opening and other entries',async()=>{const f=await encounterFixture();try{const notes=encounterPrivateNotes(f.repo,f.id,7);assert.ok(notes);assert.match(notes.join(' '),/slav/i);assert.ok(!readAloud(f.repo,f.id,7)!.match(/slaver/i));assert.ok(!notes.join(' ').includes(readAloud(f.repo,f.id,8)!.slice(0,80)));}finally{f.close();}});

test('private initial explanation is rejected, and redacted source openings never become player placeholders',async()=>{const f=await encounterFixture();try{const {encounterNarration}=await import('../src/server/gameplay/encounters/presentation');assert.match(encounterNarration(f.repo,f.id,{text:'Continue.'},{selected:true,needsPresentation:true,opening:'[Unrevealed geographic reference withheld]'})!,/privacy/);const row=draw(f,[5,3]);const notes=encounterPrivateNotes(f.repo,f.id,7)!;const note=notes.find(n=>n.length>70)!;assert.match(encounterNarration(f.repo,f.id,{text:note},{selected:true,needsPresentation:true,opening:row.opening,privateSourceConstraints:notes})!,/Private/);assert.equal(encounterHistory(f.repo,f.id)[0].status,'selected');}finally{f.close();}});

test('rollback and replay use identical private-seeded dice without revealing entropy, and actual mishaps retain priority',async()=>{const f=await encounterFixture();try{const {encounterDie}=await import('../src/server/gameplay/encounters/store');const entropy=String(f.repo.db.prepare("SELECT value FROM application_meta WHERE key='encounter_entropy_v1'").get()!.value),key=randomUUID(),j=travel(f);f.repo.db.exec('BEGIN IMMEDIATE');const first=considerEncounter(f.repo,f.id,key,'hike',state(f),state(f),j);f.repo.db.exec('ROLLBACK');assert.equal(encounterHistory(f.repo,f.id).length,0);const next=transaction(f,()=>considerEncounter(f.repo,f.id,key,'hike',state(f),state(f),j));assert.deepEqual(next.draws,first.draws);assert.ok(!JSON.stringify(encounterContext(f.repo,f.id)).includes(entropy));assert.equal(encounterDie(f.id,'test',entropy)(6),encounterDie(f.id,'test',entropy)(6));if(next.status==='selected'){next.status='resolved';saveEncounter(f.repo,next);}const mishap=draw(f,[6,6],randomUUID(),{...travel(f),mishap:{unresolved:true}});assert.equal(mishap.pacing.state,'active-danger');assert.equal(mishap.draws.length,0);assert.match(mishap.pacing.reason,/mishap/);}finally{f.close();}});

test('a changed declaration in the same actual hiking quarter cannot produce a second check',async()=>{const f=await encounterFixture();try{const j=travel(f);const original=draw(f,[1,1],randomUUID(),j);const replay=transaction(f,()=>considerEncounter(f.repo,f.id,randomUUID(),'hike',state(f),state(f),{...j,id:randomUUID()},()=>{throw Error('Same-quarter reroll');}));assert.equal(replay.id,original.id);assert.equal(encounterHistory(f.repo,f.id).length,1);}finally{f.close();}});

test('source-backed distant procession may be declined after detection, without claiming escape or moving the party',async()=>{const f=await encounterFixture();try{let faces:number[]=[];for(let a=4;a<=6;a++)for(let b=1;b<=6;b++)if(encounterSelection(f.repo,f.id,'Forest',[a,b]).entryNumber===3)faces=[a,b];assert.equal(faces.length,2);const row=draw(f,faces);row.watch={successes:1,policy:'Saved successful source detection, no escape inferred.'};saveEncounter(f.repo,row);await f.say('We observe from a distance.',async()=>({text:'You can keep your distance and choose whether to make contact.'}));const before=structuredClone(state(f));const text='You remain apart as the procession continues past without contact.';await f.say('We let them pass without contact.',async()=>({text,encounterOutcome:{kind:'avoided',summary:'The party declined contact.',excerpt:text}}));const last=encounterHistory(f.repo,f.id)[0];assert.equal(last.status,'resolved');assert.equal(last.outcome!.kind,'declined-contact');assert.deepEqual(state(f).campaign,before.campaign);assert.deepEqual(state(f).characters,before.characters);}finally{f.close();}});
