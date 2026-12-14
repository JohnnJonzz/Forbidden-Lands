import {activeEncounter,escapeProjection} from './continuity';
import { verifiedDistantProcession, readAloud } from './sources';
import type { SqliteCampaignRepository } from '../../sqlite';
import { encounterHistory, saveEncounter, defaultPolicy, type EncounterReceipt } from './store';
import { SqliteMemoryRepository } from '../../ai/memory';
import { publicEncounterMemories } from './director';
const sourceWords=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function sourceOpeningCount(text:string,opening:string){const hay=sourceWords(text),needle=sourceWords(opening);return needle?hay.split(needle).length-1:0;}
export function encounterNarration(repo:SqliteCampaignRepository,id:string,reply:{text:string},context:any,input='',rolls:any[]=[]){
 if(/\b(?:rolled? (?:a )?D66|encounter table (?:result|number)|entry (?:number|#)\s*\d+)\b/i.test(reply.text))return 'Private encounter table bookkeeping cannot be presented as player narration.';
 const session=repo.get(id)!.session;
 if(rolls.length&&!rolls.some(r=>(r.result?.gearDamage??0)>0||(r.gearDamageApplied??0)>0||(r.gearDamageManual??0)>0)) {
  for(const ch of session.characters)for(const item of ch.sheet?.gear??[]) {
   if(!item.item||/worn|frayed|damaged|broken|splintered/i.test(item.notes??''))continue;
   const label=item.item.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
   for(const sentence of reply.text.split(/[.!?]/)) {
    if(/\b(?:not|no|never|without|isn't|isn’t)\b/i.test(sentence))continue;
    if(new RegExp('\\b'+label+'\\b[^.!?]{0,45}\\b(?:worn|frayed|damaged|broken|splintered)\\b','i').test(sentence))return 'Equipment deterioration requires recorded gear damage or established item state; a non-damaging bane is not proof of wear.';
   }
  }
 }
 if(!context?.selected)return null;
 const row=activeEncounter(repo,id),originalOpening=row?.opening??context.opening;
 if(context.alreadyPresented&&originalOpening&&sourceOpeningCount(reply.text,originalOpening)>0)return 'This source opening was already presented; continue the existing scene without restarting it.';
 const assertionText=reply.text.split(/[.!?;\n]+/).filter(clause=>!/\b(?:not (?:all|everyone)|(?:is|are|has|have) not|isn't|aren't|could|would|might|if)\b/i.test(clause)).join('. ');
 if(row?.entryNumber===1&&context.alreadyPresented){const expected=escapeProjection(repo,id,row,input,rolls);for(const ch of repo.get(id)!.session.characters){const name=ch.name.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g,'\\$&');if(!expected.escaped.includes(ch.id)&&new RegExp('\\b'+name+' (?:has |is )?(?:escaped|gets clear|bypasses the mist)','i').test(assertionText))return 'A character’s escape needs their own verified source-appropriate Move result or an explicit GM adjudication.';}const all=repo.get(id)!.session.characters.every(c=>expected.escaped.includes(c.id));if(!all&&(/(?:the party|everyone|all of you|you all) (?:have |has |are |is )?(?:escaped|safe|safely (?:in|among) the trees|free of the mist|completed the detour|bypassed the mist)/i.test(assertionText)||/\b(?:all (?:four |the )?(?:adventurers|companions|party members)|the (?:whole|entire) party|you find yourselves)\b[^.!?]{0,60}\b(?:safe(?:ly)?|clear of the mist|out of the mist|escaped)\b/i.test(assertionText)))return 'Scouting or unverified narration cannot complete the party’s prescribed Move escape; the encounter remains unresolved.';}
 if(context.needsPresentation&&context.opening){
  if(context.privateSourceConstraints?.some((note:string)=>note.length>70&&reply.text.includes(note)))return 'Private source explanation cannot be recited as initial player narration; selection remains pending.';
  if(/\[Unrevealed geographic reference withheld\]/i.test(context.opening))return 'The source opening conflicts with geographic privacy; the original selection remains saved for Table GM diagnosis.';
  if(/\b(?:no encounter|nothing dangerous|completely harmless|guaranteed safe)\b/i.test(reply.text))return 'The saved encounter cannot be discarded or converted into guaranteed safety.';
  if(sourceOpeningCount(reply.text,context.opening)!==1)return 'Present the complete authorized opening exactly once within one coherent scene. The selected encounter remains pending; no automatic opening is appended.';
  const firstWords=sourceWords(context.opening).split(' ').slice(0,14).join(' ');
  if(firstWords&&sourceWords(reply.text).split(firstWords).length-1>1)return 'Repeated encounter introduction rejected; the selected result remains pending.';
 }
 return null;
}
export function finishEncounterPresentation(repo:SqliteCampaignRepository,id:string,replyId:string,input:string,context:any,outcome?:{kind:string;summary:string;excerpt:string},rolls:any[]=[]){
 const s=repo.get(id)!.session,message=s.messages.find(m=>m.id===replyId);if(!message||message.provider==='application')return;
 const row=encounterHistory(repo,id).filter(r=>r.hex===s.campaign.hex&&['selected','presented'].includes(r.status)).at(-1);
 if(row){
  if(context?.needsPresentation&&context.opening&&sourceOpeningCount(message.text,context.opening)===1){row.status='presented';row.presentedAt=new Date().toISOString();row.presentationScene={date:s.campaign.date,quarter:s.campaign.quarter,hex:s.campaign.hex};row.presentedElapsed=s.calendarState?.elapsedQuarters??0;row.messageId=replyId;}
  if(row.status==='presented'&&!/\?|\b(?:if|could|would|should|not|don't)\b/i.test(input)&&/\b(?:we|I|the party)\b.*\b(?:avoid|evade|negotiate|speak|talk|observe|fight|attack|let them pass)\b/i.test(input)){row.choices??=[];row.choices.push({input:input.slice(0,500),at:new Date().toISOString()});}
  const activeCombat=repo.db.prepare("SELECT 1 FROM combat_encounters WHERE campaign_id=? AND status='active'").get(id);
  if(row.status==='presented'&&outcome&&message.text.includes(outcome.excerpt)&&!activeCombat&&!/\?|\b(?:if|could|would|should|not|don't)\b/i.test(input)){
   const negotiated=row.entryNumber!==1&&outcome.kind==='negotiated'&&/\b(?:talk|speak|offer|negotiate|parley)\b/i.test(input)&&/\b(?:agrees?|accepts?|deal|truce|lets? .*pass|negotiat)/i.test(outcome.excerpt);
   const avoided=outcome.kind==='avoided'&&row.entryNumber===3&&(row.watch?.successes??0)>0&&/let them pass without contact/i.test(input)&&row.opening===readAloud(repo,id,3)&&verifiedDistantProcession(repo,id);
   if(negotiated||avoided){row.status='resolved';row.outcome={kind:avoided?'declined-contact':outcome.kind,summary:avoided?'The party let the distant procession pass without contact. No pursuit, successful escape, movement or combat was inferred.':outcome.summary,at:new Date().toISOString(),date:s.campaign.date,quarter:s.campaign.quarter};}
  }
  // Reuse existing evidence-linked world memories; never auto-edit old/locked canon.
  const store=new SqliteMemoryRepository(repo);
  for(const memory of store.list(id,false).filter(m=>m.source?.id===replyId&&!m.targetMemoryId&&m.status==='proposed'&&['Relationship','Rumor'].includes(m.category)&&!m.canonWarnings?.length&&message.text.includes(m.summary)))
   store.review(id,memory.id,memory.revision,'approve','New encounter relationship from accepted original narration; claim/rumor classification retained.');
  row.memoryIds=[...new Set([...(row.memoryIds??[]),...publicEncounterMemories(repo,id).filter(m=>m.source?.id===replyId).map(m=>m.id)])];saveEncounter(repo,row);
 }
 // Only genuinely captured significant public facts count, never a retold old account or casual atmosphere.
 for(const m of new SqliteMemoryRepository(repo).list(id,false).filter(m=>!m.targetMemoryId&&!m.canonWarnings?.length&&m.source?.id===replyId&&m.category==='Significant Event'&&m.knowledgeKind==='fact'&&m.importance>=4&&message.text.includes(m.summary)&&/truce|treaty|negotiat|agreement|battle|fight|rescue|escaped|concluded|settled/i.test(m.summary))){
  const key='incident:'+m.id;if(encounterHistory(repo,id).some(old=>old.triggerKey===key))continue;
  const incident:EncounterReceipt={id:key,campaignId:id,triggerKey:key,triggerReceipt:replyId,kind:'incident',date:s.campaign.date,quarter:s.campaign.quarter,hex:s.campaign.hex,terrain:s.campaign.terrain,region:null,weatherId:s.environment?.currentWeatherId??null,weatherDescription:s.campaign.weather,elapsed:s.calendarState?.elapsedQuarters??0,status:'incident',pacing:{state:'significant-scene',reason:'New accepted public significant-event memory with original reply evidence.',houseRule:true},policy:row?.policy??structuredClone(defaultPolicy),draws:[],presentedElapsed:s.calendarState?.elapsedQuarters??0,memoryIds:[m.id],createdAt:new Date().toISOString()};saveEncounter(repo,incident);
 }
}
