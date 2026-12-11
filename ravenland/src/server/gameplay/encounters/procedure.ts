import type {SqliteCampaignRepository} from '../../sqlite';
import {combatPages,citation} from '../../combat/sources';
import {encounterPrivateNotes} from './sources';
// The Guide's two-column continuation precedes the main paragraph in extraction.
// Reviewed per-entry boundaries, never full adjoining pages or unrelated encounters.
export function encounterProcedure(repo:SqliteCampaignRepository,id:string,entry:number){
 if(entry!==1){const notes=encounterPrivateNotes(repo,id,entry);return notes?{kind:'source-specific',instructions:notes,citationPolicy:'Use the selected original entry only; retain its individual mechanics, identities and motives.'}:null;}
 const pages=combatPages(repo,id,'guide');const text=pages.map(p=>p.text.replace(/[^\r\n]*\(Order #\d+\)[^\r\n]*/g,'').replace(/-\s*\n\s*/g,'').replace(/\s+/g,' ')).join(' ');
 function span(start:string,end:string){const a=text.indexOf(start),b=a<0?-1:text.indexOf(end,a+start.length);return a<0||b<0||b-a>4000?null:text.slice(a,b+end.length);}
 const main=span('The adventurers have walked into a pocket of','An adventurer engulfed by the Blood Mist');
 const continuation=span('must make an INSIGHT roll each round.','page 78).');
 if(!main||!continuation||!/MOVE.*round.*escape/i.test(main)||!/damage to Empathy/i.test(continuation)||!/Bloodling/.test(continuation))return null;
 const monster=span('Bloodlings are gaseous demons','Roll a fear attack with twelve Base Dice.');
 return {kind:'blood-mist',requirements:[{key:'source-escape',skill:'Move',actors:'not-escaped',frequency:'per-attempt',condition:'Escape by climbing or a justified source-consistent alternative; successful lookout grants the initial opportunity.'},{key:'source-exposure',skill:'Insight',actors:'trapped',frequency:'each-established-round',condition:'Only while engulfed; failure costs one Empathy and homesickness. Broken victims require source-specific rescue adjudication.'}],conditionalMonster:monster?{name:'Bloodling',privateInstructions:monster,policy:'Conditional reference only. No automatic spawn, attack or stat disclosure; unsupported monster execution uses existing GM adjudication.'}:null,instructions:[main+' '+continuation],sources:pages.filter(p=>/The adventurers have walked into a pocket of|must make an INSIGHT roll each round/.test(p.text.replace(/\s+/g,' '))).map(citation),
  priorities:['The mist encloses the party; it is not a harmless patch with a free walking detour.','Successful lookout detection permits each character to attempt the prescribed Move escape. A failed attempt leaves that individual trapped; another Move attempt is possible each round.','Scouting can inform observation, not substitute for Move or declare escape. Do not ask for the same observation again.','Engulfed victims require Insight each established round. Failure costs one Empathy and homesickness; Broken victims require rescue.','Bloodling attack is a conditional later escalation after time in the mist, never an automatic spawn from atmosphere.'],
  supported:'Only verified, action-linked individual Move outcomes can update escape progress. No automatic round passage, damage, Broken state, rescue or combat. Use existing GM adjudication for unsupported transitions, with an honest handoff rather than invented effects.'};
}
