// Controlled transport and RNG for disposable browser acceptance only.
import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {readFileSync,appendFileSync,writeFileSync} from 'node:fs';
const original=crypto.randomInt;
crypto.randomInt=function(min,max,callback){if(process.env.RAVENLAND_TEST_DICE_FILE&&typeof max==='number'&&min===1&&max<=1001&&!callback){const data=JSON.parse(readFileSync(process.env.RAVENLAND_TEST_DICE_FILE,'utf8'));const value=data.sequence?.length?data.sequence.shift():data.value;if(data.sequence)writeFileSync(process.env.RAVENLAND_TEST_DICE_FILE,JSON.stringify(data));if(value<min||value>=max)throw Error('Fixture die face is out of range.');return value;}return original.apply(this,arguments);};syncBuiltinESMExports();
const originalFetch=globalThis.fetch;
globalThis.fetch=async function(input,init){const href=typeof input==='string'?input:input instanceof URL?input.href:input.url;if(!/api\.openai\.com/.test(href))return originalFetch(input,init);const request=input instanceof Request?input:new Request(input,init),body=await request.json();appendFileSync(process.env.RAVENLAND_TEST_MODEL_LOG,JSON.stringify({kind:body.tools?'interpretation':'transition'})+'\n');return new Response(JSON.stringify({id:'controlled-transition',object:'chat.completion',created:1,model:'controlled',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:'The forest branches sway beneath the fading light.'}}],usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2}}),{headers:{'content-type':'application/json'}});};
