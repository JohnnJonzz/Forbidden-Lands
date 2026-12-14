/** Deterministic provider-only projection. Never edits persisted history or rules. */
export const GM_REQUEST_LIMIT = 96 * 1024;
export const jsonBytes = (value: unknown) => value === undefined ? 0 : Buffer.byteLength(JSON.stringify(value));
export const sectionBytes = (value: any) => Object.fromEntries(Object.entries(value ?? {}).map(([key,v]) => [key,jsonBytes(v)]));
export class ContextBudgetError extends Error {
 constructor(readonly component: string, readonly actualBytes: number, readonly limitBytes: number) {
  super(`Essential GM context cannot fit: ${component} contributes ${actualBytes} bytes; available context budget is ${limitBytes} bytes. No provider call was made. Inspect the Table GM size diagnostics.`);
 }
}
export function budgetSharedContext(raw: any, limitBytes: number) {
 const context = structuredClone(raw), before = sectionBytes(raw), omitted: string[] = [];
 const drop = (key: string) => {if(context[key] !== undefined){delete context[key]; omitted.push(key);}};
 if(context.simpleMode) {
  // UI history is not an authoritative mechanics source. Actual attachments and
  // current consumed-result evidence remain complete under their canonical keys.
  drop('batches');
  if(Array.isArray(context.history)) context.history=context.history.map((r:any)=>({id:r.id,characterId:r.characterId,name:r.name,skill:r.skill,original:{skill:r.original?.skill},result:{skill:r.result?.skill,successes:r.result?.successes,pushed:r.result?.pushed,attributeDamage:r.result?.attributeDamage,gearDamage:r.result?.gearDamage,willpower:r.result?.willpower},clock:r.clock,revision:r.revision}));
  if(context.sceneBrief) {
   for(const key of ['declaredAction','acceptedRulings','outstandingSourceRequirements','currentGeography','weather']) delete context.sceneBrief[key];
   if(context.sceneBrief.encounter) context.sceneBrief.encounter=Object.fromEntries(['mode','occurrenceId','selectionPeriod','needsPresentation'].map(k=>[k,context.sceneBrief.encounter[k]]));
   context.sceneBrief.canonicalEvidence = 'input, clock, mapContext, encounter, actionResolution and attachedRolls contain the canonical evidence; do not infer effects from old narrative.';
  }
  if(context.actionResolution) {
   // Party records already carry current equipment/talent lists. Readiness and
   // costs are retained here, including all accepted rulings and current proofs.
   context.actionResolution.actors = context.actionResolution.actors?.map((actor:any)=>{
    const canonical=context.party?.find((p:any)=>p.id===actor.id);
    if(!canonical)return actor;
    // The action projection may include talents beyond the UI's count window.
    // Move the complete list to its canonical provider location, never lose it.
    if(actor.talents)canonical.talents=actor.talents;
    const compact={...actor,talents:undefined};
    if(actor.equipment?.every((item:any)=>canonical.equipment?.some((other:any)=>JSON.stringify(item)===JSON.stringify(other))))compact.equipment=undefined;
    return compact;
   });
   if(context.actionResolution.declaration) context.actionResolution.declaration = {...context.actionResolution.declaration,text:undefined,inputReference:'input'};
  }
  // The original source procedure remains intact; duplicated requirement views
  // are retained because their actor membership is mechanically significant.
 }
 const fits=()=>jsonBytes(context)<=limitBytes;
 // Remove whole optional entries, oldest first. Never cut a rule mid-sentence,
 // an attachment, source attribution evidence, character state or obligation.
 for(const key of ['rejectedKnowledge','pendingMemories','journal','memories']) {
  while(!fits() && Array.isArray(context[key]) && context[key].length){context[key].shift();omitted.push(key+'[oldest]');}
 }
 for(const key of ['availableImages','livingWorld']) if(!fits())drop(key);
 if(Array.isArray(context.conversation)) {
  while(!fits() && context.conversation.length>4){context.conversation.shift();omitted.push('conversation[oldest]');}
 }
 // The final four recent messages are optional only after all older/background
 // material is exhausted. Essential evidence is never replaced by a summary.
 while(!fits() && context.conversation?.length){context.conversation.shift();omitted.push('conversation[oldest]');}
 const after=sectionBytes(context);
 const diagnostics={version:'gm-context-budget-v1',limitBytes,rawContextBytes:jsonBytes(raw),contextBytes:jsonBytes(context),before,after,omitted};
 if(!fits()) {
  const largest=Object.entries(after).sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0]))[0];
  return {context,diagnostics,error:new ContextBudgetError(largest?.[0]??'request envelope',largest?.[1]??0,limitBytes)};
 }
 return {context,diagnostics,error:null};
}
