import {effectiveRoll} from './talent';
import type {PendingDice} from './schema';
import {skillDisplayName} from '../rules/character-registry';
export function rollChatSummary(card:PendingDice,name:string){
 const r=card.result;name=card.phase7?.identity?.characterName??name;
 const faces=(x:typeof r)=>`Attribute [${x.attribute.join(', ')}]; Skill [${x.skillDice.join(', ')}]${x.negativeSkill?' (negative skill dice)':''}; Gear [${x.gear.join(', ')}]; Artifacts [${x.artifacts.map(d=>'D'+d.sides+':'+d.value).join(', ')}]`;
 const utility=card.metadata.utility;
 return [
  `[Saved roll: ${card.id}]`,
  `${name} — ${skillDisplayName(r.skill)}: ${utility?'utility roll':r.successes+' successes'}; ${r.pushed?'Pushed':'Not pushed'}.`,
  ...(utility?[`Utility result: ${JSON.stringify(utility)}`]:[]),
  'Original dice: '+faces(card.original), 'Final dice: '+faces(r),
  `Attribute banes: ${r.attribute.filter(v=>v===1).length}; gear banes: ${r.gear.filter(v=>v===1).length}.`,
  `Recorded attribute damage: ${r.attributeDamage} (${!r.attributeDamage?'none; informational':card.metadata.attribute?'already processed by roller for '+card.metadata.attribute+'; capped by remaining attribute':'unbound attribute; manual application remains'}).`,
  `Recorded gear damage: ${r.gearDamage}; applied: ${card.gearDamageApplied}; manual application remaining: ${card.gearDamageManual}.`,
  `Willpower gained: ${r.willpower} (${r.pushed?'already applied by roller':'none; informational'}).`,
  ...(card.talentEffects?.length?[...card.talentEffects.map(e=>`${e.name} rank ${e.rank}: ${e.cost} WP already spent; ${e.kind==='automatic'?'automatic '+e.action+' success':e.addedSuccesses+' added successes'}; dice unchanged.`),`Effective outcome: ${effectiveRoll(card).successes} effective successes (${r.successes} rolled); use the verified effect once, never spend WP again.`]:[]),
  'Chat attachment only: do not apply, resolve or consume these consequences again.',
  '[/Saved roll]',
 ].join('\n');
}
