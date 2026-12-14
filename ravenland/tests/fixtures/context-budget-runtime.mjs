import './action-resolution-runtime.mjs';
import {appendFileSync} from 'node:fs';
const original=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const req=input instanceof Request?input:new Request(input,init);
 if(new URL(req.url).hostname!=='api.openai.com')return original(input,init);
 const body=await req.clone().json(),context=JSON.parse(body.messages.at(-1).content);
 appendFileSync(process.env.RAVENLAND_WORLD_MODEL_LOG+'.budget',JSON.stringify({requestBytes:Buffer.byteLength(JSON.stringify(body))})+'\n');
 if(/blood mist still present|party waits in the trees/i.test(context.input)) {
  if(!context.encounter.resolution.trapped.length)throw Error('Expected trapped Rose in authoritative context');
  const text=/party waits/i.test(context.input)?'Rose remains trapped: waiting cannot stand in for her outstanding escape and established-round checks. The others can keep their position; no duration, dispersal or clock change has been established.':'Rose remains trapped. The encounter is unresolved; no disappearance of the mist is recorded.';
  return new Response(JSON.stringify({id:'controlled-budget',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text})}}]}),{headers:{'content-type':'application/json','x-request-id':'req_controlled_budget'}});
 }
 return original(input,init);
};
