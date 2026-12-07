// Controlled SDK transport used only by acceptance tests. No external model call.
import {appendFileSync} from 'node:fs';
const prior=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const req=input instanceof Request?input:new Request(input,init);
 if(new URL(req.url).hostname!=='api.openai.com')return prior(input,init);
 const body=await req.json(),c=JSON.parse(body.messages.at(-1).content);
 const intro='Elda is an elderly human woman tending a warding ritual. Elda claims the blight affects Thornmere livestock. She points Rose to a broken stone bridge beside the northern stream; she fears the villagers will destroy her wards.';
 const known=c.livingWorld.entities.find(e=>e.name==='Elda');
 let reply;
 if(c.input==='Rose approaches the older woman at the altar.')reply={text:intro,knowledge:{memories:[{title:'Elda',summary:intro,category:'NPC',knowledgeKind:'claim',importance:4,characterIds:[],npcIds:[],significance:'discovery',evidence:{source:'reply',excerpt:intro.slice(0,190)}}],journal:{title:'Elda and the warding ritual',text:intro,visibility:'Party Known',npcIds:[],decisions:[],discoveries:['Elda claims the blight affects Thornmere livestock.'],objectives:[],significance:'discovery',evidence:{source:'reply',excerpt:intro.slice(0,190)}}}};
 else if(c.input.includes('Elda'))reply={text:'Elda points toward the broken stone bridge. She knows where the livestock fell ill, but not what lies beyond the northern stream. Her earlier trust in Rose makes her answer quietly.'};
 else reply={text:'Fresh tracks cross the slope below the party. A torn strip of red cloth catches against a stone; no unexplored destination has been visited.'};
 appendFileSync(process.env.RAVENLAND_WORLD_MODEL_LOG,JSON.stringify({input:c.input,entityId:known?.id??null,recallsBridge:JSON.stringify(c).includes('broken stone bridge'),candidateIds:c.availableImages.map(a=>a.id),hasLivingGuidance:body.messages[0].content.includes('successful investigation earns a concrete'),contextBytes:Buffer.byteLength(JSON.stringify(c)),provider:'controlled'})+'\n');
 return new Response(JSON.stringify({id:'controlled-living-world',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(reply)}}]}),{headers:{'content-type':'application/json','x-request-id':'req_controlled_living_world'}});
};
