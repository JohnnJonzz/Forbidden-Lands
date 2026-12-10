import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, state } from './conversational-journey-fixture';
import { simpleAction } from '../src/server/gameplay/simple-actions';
import { executeEnvironment } from '../src/server/transitions/commands';
import { currentWeather, establishWeather } from '../src/server/transitions/weather';
import { writeStationarySession } from '../src/server/gameplay/completion';
import { dailyWeatherDie, establishElapsedWeather } from '../src/server/gameplay/daily-weather';
import { SqliteCampaignRepository } from '../src/server/sqlite';
import { geographicContext } from '../src/server/geography/context';
import { WEATHER_SOURCE_SHA256 } from '../src/lib/weather-hex-data';
import { timePassageIntent } from '../src/server/gameplay/conversational-time';
type F = Awaited<ReturnType<typeof setup>>;
function save(f:F,s=state(f)){f.repo.db.exec('BEGIN');try{writeStationarySession(f.repo,f.id,s);f.repo.db.exec('COMMIT');}catch(e){f.repo.db.exec('ROLLBACK');throw e;}}
function clock(f:F,quarter: 'Morning'|'Day'|'Evening'|'Night',date='1st Springrise, 1165'){const s=structuredClone(state(f));Object.assign(s.campaign,{date,quarter,weather:'Clear — synthetic starting weather',hex:'Q32'});save(f,s);}
const command=(f:F)=>({campaignId:f.id,actorId:f.actor,runId:f.run,operationId:randomUUID(),revision:f.repo.get(f.id)!.revision,reason:'Controlled explicit quarter passage',operation:'advance' as const});
const advance=(f:F)=>simpleAction(f.repo,command(f),f.principal,f.file);
function env(f:F,extra:any){return executeEnvironment(f.repo,{campaignId:f.id,actorId:f.actor,revision:f.repo.get(f.id)!.revision,requestId:randomUUID(),confirmed:true,reason:'Controlled Table GM weather ruling for this isolated test.',...extra},f.principal);}
const generated=(f:F)=>state(f).environment?.weather.filter(w=>w.provenance==='reviewed_campaign_protocol')??[];
const mechanical=(s:ReturnType<typeof state>)=>({characters:s.characters,dice:s.dice,locations:s.locations,discoveries:s.discoveries,journal:s.journal});

test('Q32 Day is untouched by reads/chat; Evening/Night retain legacy display; first Morning creates one reviewed result without character/Journal changes',async()=>{
 const f=await setup();try{
  clock(f,'Day');const before=structuredClone(state(f)),m=mechanical(before);let calls=0;
  for(let n=0;n<2;n++)assert.equal(geographicContext(f.repo,f.id).weather.description,before.campaign.weather);
  assert.equal(state(f).environment,before.environment);
  await f.say('Describe the current conditions.',async(c:any)=>{calls++;assert.equal(c.mapContext.weather.id,null);return{text:'The saved starting conditions remain in effect.'};});assert.equal(calls,1);assert.equal(generated(f).length,0);
  advance(f);assert.equal(state(f).campaign.quarter,'Evening');assert.equal(generated(f).length,0);
  advance(f);assert.equal(state(f).campaign.quarter,'Night');assert.equal(state(f).campaign.weather,before.campaign.weather);
  const c=command(f);simpleAction(f.repo,c,f.principal,f.file);const weather=structuredClone(currentWeather(state(f))!);
  assert.equal(state(f).campaign.date,'2nd Springrise, 1165');assert.equal(generated(f).length,1);assert.equal(weather.hex,'Q32');assert.equal(weather.quarter,'Morning');assert.ok(weather.wind&&weather.precipitation&&weather.temperature);assert.equal(weather.draws.filter(d=>d.dimension.startsWith('navigation')).length,2);assert.equal(weather.hexFlower!.sourceHash,WEATHER_SOURCE_SHA256);assert.match(weather.temperatureProvenance!,/house rule/);assert.deepEqual(weather.modifiers,[]);
  assert.equal(state(f).environment!.weather.length,1); // no fabricated historical starting-day weather receipt
  assert.deepEqual(mechanical(state(f)),m);assert.equal(state(f).campaign.hex,'Q32');
  assert.equal(simpleAction(f.repo,c,f.principal,f.file).replayed,true);assert.deepEqual(currentWeather(state(f)),weather);
  const reopened=new SqliteCampaignRepository(f.p.database,{readOnly:true});try{assert.deepEqual(currentWeather(reopened.get(f.id)!.session),weather);}finally{reopened.close();}
  const context=geographicContext(f.repo,f.id);assert.equal(context.weather.id,weather.id);assert.equal(context.weather.source,weather.source);assert.equal(context.weather.seasonalPhase,'springrise');
 }finally{f.close();}
});
test('exact conversational sleep request commits Morning/weather before the one narrator call; replay and invented weather prose cannot mutate the result',async()=>{
 const f=await setup();try{clock(f,'Night');const before=mechanical(structuredClone(state(f)));let calls=0;const c=f.command('We sleep until morning.');const {sharedConverse}=await import('../src/server/gameplay/shared-play');
 const reply=await sharedConverse(f.repo,c,f.principal,f.file,async(raw:any)=>{calls++;assert.equal(raw.timeTransition.committed,true);assert.equal(raw.clock.quarter,'Morning');assert.equal(raw.mapContext.weather.id,currentWeather(state(f))!.id);return{text:'Morning opens around the camp. A little breeze stirs the leaves.'};});
 assert.equal(reply.status,'planned');assert.equal(calls,1);const weather=structuredClone(currentWeather(state(f))!);assert.deepEqual(mechanical(state(f)),before);
 assert.equal((await sharedConverse(f.repo,c,f.principal,f.file,async()=>{throw Error('second call');})).text,reply.text);assert.equal(calls,1);
 await f.say('Tell me about Elda.',async()=>({text:'Rain and supernatural cold suddenly engulf the camp.'}));assert.deepEqual(currentWeather(state(f)),weather);assert.deepEqual(mechanical(state(f)),before);
 for(const text of ['Could we sleep until morning?','We plan to sleep until morning.','Do not advance one quarter.','"We sleep until morning."','We sleep until morning and move to Q30.'])assert.equal(timePassageIntent(text),null,text);
 }finally{f.close();}
});
test('stale/concurrent GM clock submissions cannot produce competing weather; same receipt replays',async()=>{
 const f=await setup();try{clock(f,'Night');const c=command(f),other={...c,operationId:randomUUID()};const results=await Promise.allSettled([Promise.resolve().then(()=>simpleAction(f.repo,c,f.principal,f.file)),Promise.resolve().then(()=>simpleAction(f.repo,other,f.principal,f.file))]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(generated(f).length,1);assert.equal(state(f).campaign.quarter,'Morning');assert.equal(simpleAction(f.repo,c,f.principal,f.file).replayed,true);}finally{f.close();}
});
test('manual daily conditions survive chat and remaining quarters; persistent manual pauses the reviewed flower until authorized resumption',async()=>{
 const f=await setup();try{clock(f,'Day');env(f,{operation:'manual-weather',description:'GM-established rain',wind:'Strong wind',precipitation:'Rain',temperature:'Cool',cadence:'daily'});const manual=structuredClone(currentWeather(state(f))!);assert.equal(geographicContext(f.repo,f.id).weather.source,'Explicit Table GM weather ruling');assert.ok(!JSON.stringify(geographicContext(f.repo,f.id).weather).includes('Controlled Table GM weather ruling'));await f.say('Describe the weather.',async()=>({text:'The established rain falls.'}));assert.deepEqual(currentWeather(state(f)),manual);advance(f);advance(f);assert.deepEqual(currentWeather(state(f)),manual);advance(f);assert.equal(generated(f).length,1);assert.ok(state(f).environment!.weather.some(w=>w.id===manual.id));
 env(f,{operation:'manual-weather',description:'A still warm day',wind:'None',temperature:'Hot',precipitation:'None',cadence:'persistent'});const persistent=structuredClone(currentWeather(state(f))!),h=structuredClone(state(f).environment!.hexFlower!);for(let n=0;n<4;n++)advance(f);assert.deepEqual(currentWeather(state(f)),persistent);assert.equal(state(f).environment!.hexFlower!.day,h.day);assert.equal(state(f).environment!.hexFlower!.enabled,false);
 env(f,{operation:'activate-hex-flower',phase:'springrise',authorizeDailyAdvancement:true,temperatureMode:'seasonal',approveReplacement:false});assert.deepEqual(currentWeather(state(f)),persistent);for(let n=0;n<4;n++)advance(f);assert.equal(generated(f).length,2);assert.equal(state(f).environment!.hexFlower!.day,h.day+1);
 const player={...f.principal,mode:undefined,playerId:'ordinary-player'};assert.throws(()=>executeEnvironment(f.repo,{campaignId:f.id,actorId:f.actor,revision:f.repo.get(f.id)!.revision,requestId:randomUUID(),confirmed:true,reason:'Unauthorized attempt to change the established weather.',operation:'manual-weather',description:'Forged'},player),/Table GM/);
 }finally{f.close();}
});
test('multi-date elapsed clock commits step every Morning using the existing flower; phase follows the actual calendar and approved modifiers stay house rules',async()=>{
 const f=await setup();try{clock(f,'Night','44th Springrise, 1165');advance(f);const before=structuredClone(state(f));before.environment!.hexFlower!.modifiersApproved=true;before.environment!.calendar={phases:[{name:'Springrise',days:45},{name:'Springwane',days:46}],source:'Controlled campaign calendar',reason:'Controlled confirmed festival boundaries for this test campaign.'};save(f,before);
 const start=structuredClone(state(f)),after=structuredClone(start);after.campaign.date='2nd Springwane, 1165';after.calendarState!.elapsedQuarters+=12;
 const expected=structuredClone(start);
 // 45th Springrise Morning + 12 quarters = 3rd Springwane Morning.
 after.campaign.date='3rd Springwane, 1165';
 for(const date of ['1st Springwane, 1165','2nd Springwane, 1165','3rd Springwane, 1165']){expected.campaign.date=date;establishWeather(expected,'expected',dailyWeatherDie(f.id,`${1165}:springwane:${date[0]}`));}
 save(f,after);assert.equal(generated(f).length,4);assert.equal(state(f).environment!.hexFlower!.day,start.environment!.hexFlower!.day+3);assert.equal(currentWeather(state(f))!.hexFlower!.phase,'springwane');assert.deepEqual(state(f).environment!.hexFlower,expected.environment!.hexFlower);assert.deepEqual(currentWeather(state(f))!.draws,currentWeather(expected)!.draws);assert.ok(currentWeather(state(f))!.modifiers.every(m=>m.provenance==='campaign_weather_house_rule'));assert.deepEqual(mechanical(state(f)),mechanical(start));
 }finally{f.close();}
});
test('a failed clock transaction publishes neither time nor weather; retry recovers the same daily dice after rollback',async()=>{
 const f=await setup();try{clock(f,'Night');const before=structuredClone(state(f)),c=command(f);let captured:any;
 f.repo.db.function('capture_weather',json=>{captured=JSON.parse(String(json)).environment.weather.at(-1);return 1;});
 f.repo.db.exec("CREATE TRIGGER fail_weather BEFORE UPDATE ON campaigns WHEN json_extract(NEW.public_state,'$.environment.currentWeatherId') IS NOT NULL BEGIN SELECT capture_weather(NEW.public_state); SELECT RAISE(ABORT,'controlled clock failure'); END");
 assert.throws(()=>simpleAction(f.repo,c,f.principal,f.file),/controlled clock failure/);assert.deepEqual(state(f),before);assert.equal(f.repo.db.prepare('SELECT count(*) n FROM phase72_commands WHERE operation_id=?').get(c.operationId)!.n,0);assert.ok(captured);
 f.repo.db.exec('DROP TRIGGER fail_weather');simpleAction(f.repo,c,f.principal,f.file);assert.deepEqual(currentWeather(state(f))!.draws,captured.draws);assert.deepEqual(currentWeather(state(f))!.hexFlower,captured.hexFlower);assert.equal(currentWeather(state(f))!.id,captured.id);
 }finally{f.close();}
});
test('invalid calendar/protocol fails atomically without a provider call or replacing prior weather',async()=>{
 const f=await setup();try{clock(f,'Night','1st Unknownseason, 1165');const before=structuredClone(state(f));let calls=0;await assert.rejects(f.say('We sleep until morning.',async()=>{calls++;return{text:'Should never be called'};}),/recognized calendar phase/);assert.deepEqual({...state(f),messages:[]},{...before,messages:[]});assert.equal(calls,0);assert.equal(generated(f).length,0);}finally{f.close();}
});
test('provider failure after a committed Morning reports the committed clock; retry cannot advance or reroll again',async()=>{
 const f=await setup();try{clock(f,'Night');const {sharedConverse}=await import('../src/server/gameplay/shared-play');const c=f.command('Advance one quarter.');let calls=0;
 const result=await sharedConverse(f.repo,c,f.principal,f.file,async()=>{calls++;throw Error('Controlled provider unavailable');});assert.equal(result.status,'provider_error');assert.match(result.providerError!.message,/clock advanced/);assert.equal(result.timeTransition.committed,true);const after=structuredClone(state(f));
 const retry=await sharedConverse(f.repo,c,f.principal,f.file,async()=>{throw Error('second call');});assert.equal(retry.text,result.text);assert.deepEqual(state(f),after);assert.equal(calls,1);assert.equal(generated(f).length,1);
 }finally{f.close();}
});
test('a quarter override restores the saved daily weather at the next quarter without a flower step or new daily receipt',async()=>{
 const f=await setup();try{clock(f,'Night');advance(f);const daily=structuredClone(currentWeather(state(f))!),day=state(f).environment!.hexFlower!.day;
 env(f,{operation:'manual-weather',description:'A brief Table GM-selected shower',precipitation:'Rain',cadence:'quarter'});const manual=structuredClone(currentWeather(state(f))!);assert.equal(manual.cadence,'quarter');advance(f);
 assert.deepEqual(currentWeather(state(f)),daily);assert.equal(state(f).environment!.hexFlower!.day,day);assert.equal(generated(f).length,1);assert.ok(state(f).environment!.weather.some(w=>w.id===manual.id));
 }finally{f.close();}
});
test('same-day reviewed wind/temperature changes retain cached dice, distinguish Book mode approval and reset on the next Morning',async()=>{
 const f=await setup();try{clock(f,'Night');advance(f);const first=structuredClone(currentWeather(state(f))!);assert.throws(()=>env(f,{operation:'adjust-hex-flower',temperatureMode:'book',approveReplacement:true}),/approval/);
 env(f,{operation:'adjust-hex-flower',temperatureOverride:'Hot',windOverride:'s',approveReplacement:true,approveModifiers:true});const adjusted=currentWeather(state(f))!;assert.equal(adjusted.wind,'Strong wind');assert.equal(adjusted.temperature,'Hot');assert.match(adjusted.temperatureProvenance!,/GM override/);assert.deepEqual(adjusted.draws,first.draws);assert.equal(adjusted.hexFlower!.day,first.hexFlower!.day);assert.ok(geographicContext(f.repo,f.id).weather.changesToday.some(old=>old.id===first.id));assert.ok(adjusted.modifiers.every(m=>m.provenance==='campaign_weather_house_rule'));
 for(let n=0;n<4;n++)advance(f);assert.equal(currentWeather(state(f))!.hexFlower!.tempOverride,null);assert.equal(currentWeather(state(f))!.hexFlower!.windOverride,null);assert.equal(currentWeather(state(f))!.hexFlower!.day,first.hexFlower!.day+1);
 }finally{f.close();}
});
test('unmarked existing manual weather is carried without enabling a flower or inventing wind, temperature or precipitation',async()=>{
 const f=await setup();try{clock(f,'Night');const s=structuredClone(state(f));s.campaign.weather='Established Table GM fog';save(f,s);advance(f);const w=currentWeather(state(f))!;assert.equal(w.description,'Established Table GM fog');assert.equal(w.provenance,'legacy_manual');assert.equal(w.wind,null);assert.equal(w.precipitation,null);assert.equal(w.temperature,null);assert.equal(state(f).environment!.hexFlower,null);assert.equal(generated(f).length,0);
 }finally{f.close();}
});
test('an ordinary player cannot commit conversational time or weather, and an invalid Book mode cannot lose prior authoritative weather',async()=>{
 const f=await setup();try{clock(f,'Night');const {sharedConverse}=await import('../src/server/gameplay/shared-play');let calls=0;const player={...f.principal,mode:undefined,playerId:'ordinary-player'};const before=structuredClone(state(f));await assert.rejects(sharedConverse(f.repo,f.command('We sleep until morning.'),player,f.file,async()=>{calls++;return{text:'Not called'};}),/Table GM/);assert.equal(calls,0);assert.deepEqual(state(f).campaign,before.campaign);assert.equal(state(f).environment,before.environment);
 advance(f);for(let n=0;n<3;n++)advance(f);const bad=structuredClone(state(f));bad.environment!.hexFlower!.temperatureMode='book';bad.environment!.hexFlower!.bookTemperatureApproved=false;save(f,bad);const prior=structuredClone(state(f));assert.throws(()=>advance(f),/Book of Beasts/);assert.deepEqual(state(f),prior);
 env(f,{operation:'adjust-hex-flower',temperatureMode:'book',reviewBookTemperature:true,approveReplacement:true});assert.match(currentWeather(state(f))!.temperatureProvenance!,/not verified/);advance(f);assert.equal(currentWeather(state(f))!.hexFlower!.temperatureMode,'book');assert.ok(currentWeather(state(f))!.draws.some(d=>d.dimension.includes('Book of Beasts')));assert.deepEqual(mechanical(state(f)),mechanical(prior));
 }finally{f.close();}
});
