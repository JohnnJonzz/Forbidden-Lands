import type { SqliteCampaignRepository } from '../../sqlite';
import type { Session, Quarter } from '../../../lib/types';
import { dateKey } from '../../../lib/calendar';
import { SqliteMemoryRepository } from '../../ai/memory';
import { currentWeather } from '../../transitions/weather';
import { encounterSources, encounterSelection, readAloud } from './sources';
import { encounterHistory, encounterPolicy, encounterDie, saveEncounter, stableEncounter, type EncounterReceipt } from './store';
export interface TravelOpportunity {id:string;before:{date:string;quarter:Quarter;hex:string};after?:{date:string;quarter:Quarter;hex:string};entered:string[];route:string[];destination?:string;allowance:number;status:string;watchRollId?:string;mishap?:{unresolved:boolean};}
export function publicEncounterMemories(repo:SqliteCampaignRepository,id:string){return new SqliteMemoryRepository(repo).list(id,false).filter(m=>!m.targetMemoryId&&['approved','corrected'].includes(m.status));}
function danger(repo:SqliteCampaignRepository,id:string,s:Session){
 if(repo.db.prepare("SELECT 1 FROM combat_encounters WHERE campaign_id=? AND status='active'").get(id))return 'Actual active combat remains authoritative; no unrelated interruption is added.';
 const pending=encounterHistory(repo,id).find(r=>r.hex===s.campaign.hex&&['selected','presented','source-incomplete'].includes(r.status));
 if(pending)return 'An established encounter is still unresolved in this hex; continue it without a second selection.';
 if(publicEncounterMemories(repo,id).some(m=>m.knowledgeKind==='fact'&&m.storyState==='active'&&/\b(?:pursuing|pursuers|pursuit|following the party|stalking the party)\b/i.test(m.summary)&&(!m.hexIds.length||m.hexIds.includes(s.campaign.hex))))return 'An accepted active pursuing threat must continue; pacing grants no immunity from it.';
 return null;
}
export function considerEncounter(repo:SqliteCampaignRepository,id:string,trigger:string,kind:'hike'|'stationary',before:Session,after:Session,j?:TravelOpportunity,die?: (sides:number)=>number){
 if(!repo.db.isTransaction)throw Error('Encounter selection requires the committing gameplay transaction.');
 const period=j?.before??before.campaign,key=kind==='hike'?'hike:'+j!.id:'stationary:'+dateKey(period.date,before.environment?.calendar),history=encounterHistory(repo,id),old=history.find(r=>r.triggerKey===key||(kind==='hike'&&r.kind==='hike'&&dateKey(r.date,before.environment?.calendar)===dateKey(period.date,before.environment?.calendar)&&r.quarter===period.quarter));if(old)return old;
 const policy=encounterPolicy(repo,id),hex=after.campaign.hex,map=repo.db.prepare('SELECT public_data FROM geography_hexes WHERE coordinate=?').get(hex),geo=map?JSON.parse(String(map.public_data)):null,w=currentWeather(before);
 const r:EncounterReceipt={id:'encounter:'+stableEncounter(id+':'+key),campaignId:id,triggerKey:key,triggerReceipt:trigger,kind,date:period.date,quarter:period.quarter,hex,terrain:geo?.terrain??'',region:geo?.region??null,weatherId:w?.id??null,weatherDescription:w?.description??before.campaign.weather,elapsed:before.calendarState?.elapsedQuarters??0,status:'suppressed',pacing:{state:'normal',reason:'Verified hiking-quarter or stationary daily opportunity.',houseRule:false},policy,draws:[],createdAt:new Date().toISOString()};
 const scout=after.dice?.find(d=>d.id===j?.watchRollId);if(scout)r.watch={successes:scout.result.successes,policy:'Scouting does not cancel encounter eligibility. Straight-roll detection applies only to threats that are not actively ambushing; no opposed success, safe passage or surprise attack is inferred.'};
 const persist=()=>{saveEncounter(repo,r);return r;};
 // These are separate from encounter eligibility: no fake negative draw is recorded.
 if(!policy.enabled){r.pacing={state:'disabled',reason:'Table GM disabled automatic random checks; established dangers remain in force.',houseRule:true};return persist();}
 const ongoing=danger(repo,id,after);if(ongoing){r.pacing={state:'active-danger',reason:ongoing,houseRule:false};return persist();}
 if(j?.mishap?.unresolved){r.pacing={state:'active-danger',reason:'The committed navigation mishap remains unresolved; it is not suppressed or converted into safety.',houseRule:false};return persist();}
 try{r.source=encounterSources(repo,id,r.terrain);}catch(error){r.status='source-unavailable';r.pacing.reason=(error as Error).message;return persist();}
 const site=(after.locations??[]).find(l=>l.hex===hex&&l.status!=='Rumored'&&/village|ruin|castle|dungeon|adventure|settlement/i.test(l.type));
 if(site){r.pacing={state:kind==='hike'?'site-arrival':'site-content',reason:kind==='hike'?'Known recorded adventure-site hex: Guide recommendation favors site content instead of a random interruption.':'House policy prioritizes existing site content while stationary; the printed recommendation specifically concerns entry.',houseRule:kind==='stationary',siteId:site.id};return persist();}
 const destination=j?.destination?(after.locations??[]).find(l=>l.hex===j.destination&&l.status!=='Rumored'):null;
 const remaining=j?j.route.slice(j.entered.length):[];
 if(policy.approachPriority&&destination&&remaining.length>0&&remaining.length<=Math.max(0,j!.allowance-j!.entered.length)&&remaining.at(-1)===destination.hex&&remaining.every((h,i)=>!!repo.db.prepare('SELECT 1 FROM geography_edges WHERE from_hex=? AND to_hex=?').get(i?remaining[i-1]:hex,h))&&!history.some(old=>old.pacing.state==='destination-approach'&&old.pacing.siteId===destination.id&&dateKey(old.date,before.environment?.calendar)===dateKey(period.date,before.environment?.calendar))){r.pacing={state:'destination-approach',reason:'Saved route/remaining capacity verify imminent known-site approach; at most one approach suppression per site/day.',houseRule:true,siteId:destination.id};return persist();}
 const recent=history.some(h=>h.presentedElapsed!==undefined&&r.elapsed-h.presentedElapsed>=0&&r.elapsed-h.presentedElapsed<policy.breathingQuarters);
 const recentCombat=repo.db.prepare("SELECT state_json FROM combat_encounters WHERE campaign_id=? AND status='ended'").all(id).some(row=>{const e=JSON.parse(String(row.state_json));return !e.administrativeAbort&&e.pacingClock&&r.elapsed-e.pacingClock.elapsedQuarters>=0&&r.elapsed-e.pacingClock.elapsedQuarters<policy.breathingQuarters;});
 if(recent||recentCombat){r.pacing={state:'breathing-room',reason:'Bounded cooldown after a durably presented significant event or clock-stamped completed combat. Existing threats were checked first.',houseRule:true};return persist();}
 const last=history.filter(h=>h.presentedElapsed!==undefined).at(-1);if(last&&r.elapsed-last.presentedElapsed!>=4)r.pacing={state:'wilderness-pressure',reason:'Ordinary source odds resume after quiet wilderness time; no accumulated or guaranteed ambush.',houseRule:false};
 const recentEntries=history.filter(h=>h.entryNumber&&['selected','presented','deferred','resolved','source-incomplete'].includes(h.status));
 const entropy=repo.db.prepare("SELECT value FROM application_meta WHERE key='encounter_entropy_v1'").get();
 if(!entropy)throw Error('Encounter operational entropy is missing; no check was committed.');
 const draw=die??encounterDie(id,key,String(entropy.value));
 for(let n=0;n<policy.repeatDrawLimit;n++){
  const faces=[draw(6),draw(6)] as [number,number],result=encounterSelection(repo,id,r.terrain,faces),entry=result.entryNumber;
  const recurring=policy.recurring.includes(entry),repeatable=policy.repeatable.includes(entry);
  const invalid=entry>0&&(!repeatable&&!recurring&&recentEntries.some(h=>h.entryNumber===entry)||repeatable&&recentEntries.some(h=>h.entryNumber===entry&&r.elapsed-h.elapsed>=0&&r.elapsed-h.elapsed<4));
  r.draws.push({faces,d66:faces[0]*10+faces[1],entryNumber:entry,accepted:!invalid,reason:invalid?'Recorded campaign repetition house rule requires a bounded replacement.':'Original source result retained.'});
  if(invalid)continue;
  r.entryNumber=entry;if(entry)r.entryIdentity=r.source!.tableId+':entry:'+entry;
  if(!entry){r.status='none';return persist();} // A genuine zero is never rerolled into danger.
  r.repeatability=recurring?'recurring-house-rule':repeatable?'repeatable-house-rule':'unique-house-rule';r.selectedAt=new Date().toISOString();
  r.opening=readAloud(repo,id,entry)??undefined;r.status=r.opening?'selected':'source-incomplete';return persist();
 }
 r.status='repeat-deferred';r.pacing.reason='Bounded repetition replacements exhausted; original draws remain saved, with no invented alternative or future ambush debt.';return persist();
}
export function encounterTravel(repo:SqliteCampaignRepository,id:string,trigger:string,before:Session,after:Session,j:TravelOpportunity,die?:(n:number)=>number){
 if(before.campaign.hex!==after.campaign.hex) for(const old of encounterHistory(repo,id).filter(r=>r.hex===before.campaign.hex&&['selected','presented','source-incomplete'].includes(r.status))){old.status='deferred';old.outcome={kind:'left-scene-unresolved',summary:'The party committed departure; this event remains at its original hex and is not teleported or erased.',at:new Date().toISOString(),date:after.campaign.date,quarter:after.campaign.quarter};saveEncounter(repo,old);}
 if(j.entered.length&&before.campaign.hex!==after.campaign.hex||j.after&&(before.campaign.date!==after.campaign.date||before.campaign.quarter!==after.campaign.quarter))return considerEncounter(repo,id,trigger,'hike',before,after,j,die);return null;}
export function encounterStationary(repo:SqliteCampaignRepository,id:string,trigger:string,before:Session,after:Session){return considerEncounter(repo,id,trigger,'stationary',before,after);}
