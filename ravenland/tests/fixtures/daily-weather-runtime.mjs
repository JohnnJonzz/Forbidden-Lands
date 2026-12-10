// Controlled SDK transport; no paid provider request and no state mutation.
import {appendFileSync} from 'node:fs';
const real=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const req=input instanceof Request?input:new Request(input,init);
 if(new URL(req.url).hostname!=='api.openai.com')return real(input,init);
 const body=await req.json(),c=JSON.parse(body.messages.at(-1).content),w=c.mapContext.weather;
 appendFileSync(process.env.RAVENLAND_WORLD_MODEL_LOG,JSON.stringify({input:c.input,weather:w,clock:c.clock,timeTransition:c.timeTransition??null,guidance:body.messages[0].content.includes('Weather in mapContext.weather is authoritative')})+'\n');
 const text=c.timeTransition?.committed?'Morning arrives at camp. The conditions are '+w.description+'. What do you do next?':'The current conditions remain '+w.description+'.';
 return new Response(JSON.stringify({id:'controlled-daily-weather',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text})}}]}),{headers:{'content-type':'application/json','x-request-id':'req_controlled_daily_weather'}});
};
