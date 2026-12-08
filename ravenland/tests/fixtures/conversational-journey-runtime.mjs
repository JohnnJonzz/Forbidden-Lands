// Controlled SDK transport: no external API calls, no game-state writes.
import {appendFileSync} from 'node:fs';
const real=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const request=input instanceof Request?input:new Request(input,init);
 if(new URL(request.url).hostname!=='api.openai.com')return real(input,init);
 const body=await request.json(),c=JSON.parse(body.messages.at(-1).content),j=c.journeyTransition;
 const text=j?.notice||'The party remains at the recorded location; the trail ahead is quiet.';
 appendFileSync(process.env.RAVENLAND_WORLD_MODEL_LOG,JSON.stringify({provider:'controlled',hex:c.mapContext.current?.coordinate,terrain:c.mapContext.current?.terrain,quarter:c.clock.quarter,status:j?.intent?.status,hiddenLeak:JSON.stringify(c.mapContext).includes('Hidden Needle'),guidance:body.messages[0].content.includes('journeyTransition'),attached:c.attachedRolls.length})+'\n');
 return new Response(JSON.stringify({id:'controlled-journey',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text})}}]}),{headers:{'content-type':'application/json','x-request-id':'req_controlled_journey'}});
};
