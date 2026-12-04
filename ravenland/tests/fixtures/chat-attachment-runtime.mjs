import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {appendFileSync} from 'node:fs';
const random=crypto.randomInt,faces=[1,1,3,3,1,3,6,2,1];
crypto.randomInt=function(min,max,cb){return min===1&&max===7&&!cb?(faces.shift()??2):random.apply(this,arguments);};syncBuiltinESMExports();
const prior=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
 if(url.hostname!=='api.openai.com')return prior(input,init);
 const req=input instanceof Request?input:new Request(input,init),body=await req.json(),c=JSON.parse(body.messages.at(-1).content),r=c.attachedRolls?.[0];
 if(!r)throw Error('Missing authoritative attached roll context');
 appendFileSync(process.env.RAVENLAND_LIBRARY_MODEL_LOG,JSON.stringify({input:c.input,rollId:r.rollId,successes:r.result.successes,attributeDamage:r.result.attributeDamage,gearDamage:r.result.gearDamage,pushed:r.result.pushed,canonicalPolicy:body.messages[0].content.includes('campaign display alias Sneak')})+'\n');
 const text=`${r.character} slips past the sentry with ${r.result.successes} success. The pushed effort leaves a strain; the roller already recorded attribute damage and Willpower. Any unbound gear damage remains for manual handling; chat applies nothing again.`;
 return new Response(JSON.stringify({id:'controlled-attachment',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text})}}]}),{headers:{'content-type':'application/json','x-request-id':'req_controlled_attachment'}});
};
