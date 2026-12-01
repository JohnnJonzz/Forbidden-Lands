process.env.RAVENLAND_CONTROLLED_PROVIDER='1';
// Controlled SDK transport. Never sends credentials or requests to the network.
import {appendFileSync,readFileSync} from 'node:fs';
const prior=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const href=typeof input==='string'?input:input instanceof URL?input.href:input.url;
 if(new URL(href).hostname!=='api.openai.com')return prior(input,init);
 const request=input instanceof Request?input:new Request(input,init),body=await request.json(),context=JSON.parse(body.messages.at(-1).content);
 const chronicle=context.purpose==='daily_chronicle',recall=/remember.*night/i.test(context.input??'');
 if(chronicle&&(JSON.stringify(context).includes('OTHER_DAY_MARKER')||context.messages.some(m=>m.text.startsWith('Pending dice:'))))throw Error('Incorrect Chronicle day filtering');
 if(recall&&!JSON.stringify(context.journal).includes('leaf motifs'))throw Error('Saved Chronicle was not retrieved');
 appendFileSync(process.env.RAVENLAND_CHRONICLE_MODEL_LOG,JSON.stringify({chronicle,recall,bytes:Buffer.byteLength(JSON.stringify(context)),partial:context.partialDay??null,secretLeak:JSON.stringify(context).includes('PRIVATE_MARKER')})+'\n');
 let mode='normal';try{mode=readFileSync(process.env.RAVENLAND_CHRONICLE_CONTROL,'utf8');}catch{}
 if(chronicle&&mode==='reject')return new Response(JSON.stringify({error:{message:'Controlled Chronicle provider rejection',type:'rate_limit_error',code:'rate_limit_exceeded'}}),{status:429,headers:{'content-type':'application/json'}});
 if(chronicle)await new Promise(r=>setTimeout(r,350));
 const text=chronicle?'Elyanna watched the Dark Forest while her companions slept. A fox crossed the roots beyond their fire, then slipped away. She returned to camp and carved delicate leaf motifs into a walking stick. No magical property or equipment change was established. Rose remained suspicious of the merchant’s unverified caravan claim.':recall?'During that night in the Dark Forest, Elyanna saw a fox and carved leaf motifs into a walking stick. This was a peaceful character moment: no magical property or automatic inventory change was recorded. Rose’s suspicion of the merchant remained unresolved.':'The companions wake at their established campsite. The completed Night is recorded; the new Morning awaits their intentions.';
 return new Response(JSON.stringify({id:'controlled-chronicle',object:'chat.completion',created:1,model:'controlled',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text})}}]}),{headers:{'content-type':'application/json','x-request-id':'req_controlled_chronicle'}});
};
