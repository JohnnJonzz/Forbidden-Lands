// Controlled OpenAI SDK transport. No external provider requests or state writes.
import {appendFileSync} from 'node:fs';
const real=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const request=input instanceof Request?input:new Request(input,init);
 if(new URL(request.url).hostname!=='api.openai.com')return real(input,init);
 const body=await request.json(),c=JSON.parse(body.messages.at(-1).content),g=c.mapContext;
 const text=c.journeyTransition?.notice||`At ${g.current.coordinate}, the ${g.current.terrain} closes around the old road. A snapped branch catches your attention; the distant cairn remains a recorded landmark, and the henge remains an unlocated rumor.`;
 appendFileSync(process.env.RAVENLAND_WORLD_MODEL_LOG,JSON.stringify({provider:'controlled',hex:g.current?.coordinate,terrain:g.current?.terrain,quarter:c.clock.quarter,nearby:g.nearby.map(h=>h.coordinate),hiddenLeak:JSON.stringify(c).includes('Hidden Needle'),lead:g.known.accounts.find(a=>a.title==='Unlocated Henge'),road:g.current.routes,bytes:Buffer.byteLength(JSON.stringify(g)),totalBytes:Buffer.byteLength(JSON.stringify(c)),guidance:body.messages[0].content.includes('read-only bounded projection')})+'\n');
 return new Response(JSON.stringify({id:'controlled-geography',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text})}}]}),{headers:{'content-type':'application/json','x-request-id':'req_controlled_geography'}});
};
