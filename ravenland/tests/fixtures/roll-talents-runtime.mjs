import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {appendFileSync} from 'node:fs';
const random=crypto.randomInt,faces=[3,3,3,3,2,2,2,2];
crypto.randomInt=function(min,max,cb){return min===1&&max===7&&!cb?(faces.shift()??2):random.apply(this,arguments);};syncBuiltinESMExports();
const real=globalThis.fetch;
globalThis.fetch=async(input,init)=>{const request=input instanceof Request?input:new Request(input,init);if(new URL(request.url).hostname!=='api.openai.com')return real(input,init);const body=await request.json(),c=JSON.parse(body.messages.at(-1).content),r=c.attachedRolls?.[0];appendFileSync(process.env.RAVENLAND_WORLD_MODEL_LOG,JSON.stringify({provider:'controlled',hex:c.journeyAuthority.currentHex,rawSuccesses:r?.result.successes,effective:r?.effective.success,quarter:c.clock.quarter})+'\n');const text='You reach '+c.journeyAuthority.currentHex+'. The saved talent resolves navigation; its Willpower cost is already recorded.';return new Response(JSON.stringify({choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text})}}]}),{headers:{'content-type':'application/json','x-request-id':'req_controlled_talent'}});};
