import {actionSkill} from '../action-resolution';
import type {SqliteCampaignRepository} from '../../sqlite';
import {encounterHistory,saveEncounter,type EncounterReceipt} from './store';
import {encounterSources} from './sources';
import {encounterProcedure} from './procedure';
import {standardSkill} from '../../../lib/rules/character-registry';
export function activeEncounter(repo:SqliteCampaignRepository,id:string){const s=repo.get(id)!.session;return encounterHistory(repo,id).filter(r=>r.hex===s.campaign.hex&&['selected','presented','source-incomplete'].includes(r.status)).at(-1);}
export function escapeProjection(repo:SqliteCampaignRepository,id:string,row:EncounterReceipt,input:string,rolls:any[]){
 const escaped=new Set(row.progress?.escapedCharacterIds??[]),trapped=new Set(row.progress?.trappedCharacterIds??[]),used=new Set([...(row.progress?.usedRollIds??[]),...(row.progress?.actions.flatMap(a=>a.rolls.map(r=>r.id))??[])]);
 let verified=false;try{verified=encounterSources(repo,id,row.terrain).sha256===row.source?.sha256&&!!encounterProcedure(repo,id,1);}catch{/* Preserve the selected edition; do not substitute another source. */}
 const strip=(s:string)=>s.replace(/\[Saved roll: [a-f0-9-]{36}\](?:[\s\S]*?\[\/Saved roll\])?/gi,'').trim();const action=strip(input)||row.progress?.actions.slice().reverse().map(a=>strip(a.input)).find(Boolean)||'';
 const scopedEquivalent=rolls.some(r=>actionSkill(repo,id,row.id,r)==='move'&&(r.substitution||row.rulings?.some(a=>a.kind==='modifier'&&a.characterId===r.characterId&&standardSkill(a.forSkill)?.id==='move'&&a.date===repo.get(id)!.session.campaign.date&&a.quarter===repo.get(id)!.session.campaign.quarter)));
 if(row.entryNumber!==1||!verified||(!scopedEquivalent&&!/(?:escap|climb|evad|avoid|detour|get (?:away|clear)|out of the mist)/i.test(action)))return {escaped:[...escaped],trapped:[...trapped]};
 const clock=repo.get(id)!.session.campaign;
 for(const r of rolls){if(!r.clock||r.clock.date!==clock.date||r.clock.quarter!==clock.quarter||Date.parse(r.createdAt)<Date.parse(row.presentedAt??row.createdAt))continue;if(used.has(r.rollId)&&(r.revision??0)<=(row.progress?.rollRevisions?.[r.rollId]??0)||actionSkill(repo,id,row.id,r)!=='move'||r.metadata?.attribute!==(standardSkill(r.original.skill)?.attribute??'agility')||!((row.watch?.successes??0)>0||trapped.has(r.characterId)))continue;if(r.effective.successes>0){escaped.add(r.characterId);trapped.delete(r.characterId);}else trapped.add(r.characterId);}
 return {escaped:[...escaped],trapped:[...trapped]};
}
export function recordEncounterProgress(repo:SqliteCampaignRepository,id:string,replyId:string,input:string,rolls:any[],application=false){
 const row=activeEncounter(repo,id);if(!row||row.status!=='presented')return;
 const used=new Set([...(row.progress?.usedRollIds??[]),...(row.progress?.actions.flatMap(a=>a.rolls.map(r=>r.id))??[])]),fresh=rolls.filter(r=>!used.has(r.rollId)||(r.revision??0)>(row.progress?.rollRevisions?.[r.rollId]??0));
 if(row.progress?.actions.some(a=>a.replyId===replyId)||rolls.length&&!fresh.length)return;
 const projected=application?{escaped:row.progress?.escapedCharacterIds??[],trapped:row.progress?.trappedCharacterIds??[]}:escapeProjection(repo,id,row,input,fresh);
 row.progress={rollRevisions:{...(row.progress?.rollRevisions??{}),...Object.fromEntries(fresh.map(r=>[r.rollId,r.revision??0]))},usedRollIds:row.progress?.usedRollIds,escapedCharacterIds:projected.escaped,trappedCharacterIds:projected.trapped,actions:[...(row.progress?.actions??[]),{replyId,input:input.slice(0,600),kind:application?'verified-roll-acknowledgement':'accepted-continuation',rolls:fresh.map(r=>({id:r.rollId,characterId:r.characterId,skill:r.original.skill,successes:r.effective.successes}))}].slice(-24)};
 // Stable consumed IDs outlive the bounded model-facing action window.
 row.progress.usedRollIds=[...new Set([...(row.progress.usedRollIds??[]),...used,...fresh.map(r=>r.rollId)])];
 if(row.entryNumber===1&&repo.get(id)!.session.characters.every(c=>projected.escaped.includes(c.id))){row.status='resolved';const c=repo.get(id)!.session.campaign;row.outcome={kind:'source-move-escape',summary:'Every party member has a verified, action-linked Move escape. No clock, damage or combat inferred.',at:new Date().toISOString(),date:c.date,quarter:c.quarter};}
 saveEncounter(repo,row);
}
