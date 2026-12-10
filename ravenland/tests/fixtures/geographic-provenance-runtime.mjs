// Controlled SDK transport only. No paid network call and no direct persistence.
import {appendFileSync} from 'node:fs';
const real=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const req=input instanceof Request?input:new Request(input,init);if(new URL(req.url).hostname!=='api.openai.com')return real(input,init);
 const body=await req.json(),c=JSON.parse(body.messages.at(-1).content),feature=c.mapContext.known.accounts.find(a=>a.geography?.kind==='creek');
 let reply;
 if(c.input.startsWith('Investigate')){const text='You investigate the Split Pine creek here, following its narrow banks beneath a forked tree.';reply={text,knowledge:{memories:[{title:'Split Pine creek',summary:text,category:'Location',knowledgeKind:'fact',importance:4,characterIds:[],npcIds:[],significance:'discovery',evidence:{source:'reply',excerpt:text},geography:{kind:'creek',extent:'encountered',relative:'East of camp within this hex'}}],journal:{title:'The local creek',text,visibility:'Party Known',npcIds:[],decisions:[],discoveries:[text],objectives:[],significance:'discovery',evidence:{source:'reply',excerpt:text}}}};}
 else if(c.input.startsWith('Revisit')){const text='You recognize the Split Pine creek here and examine its familiar bank.';reply={text,knowledge:{memories:[{title:'Split Pine creek',summary:text,category:'Location',knowledgeKind:'fact',importance:4,characterIds:[],npcIds:[],significance:'discovery',evidence:{source:'reply',excerpt:text},geography:{kind:'creek',extent:'encountered',referenceId:feature.id}}]}};}
 else if((c.input.startsWith('GM, was the small creek')||c.input.startsWith('Unsupported')||c.input.startsWith('Was the creek mapped, mentioned')))reply={text:'The creek ... is indeed part of the established campaign geography ... Your campaign map explicitly includes this winding creek ... confirmed ... by references in Elda’s account.'};
 else reply={text:'The creek was introduced in my earlier narration here. It is not confirmed as a printed waterway, and I cannot verify earlier NPC testimony.'};
 appendFileSync(process.env.RAVENLAND_WORLD_MODEL_LOG,JSON.stringify({controlled:true,input:c.input,featureId:feature?.id,origin:feature?.geography?.origin,introduction:feature?.geography?.introduction?.messageId,sourceEvidence:c.mapContext.known.sourceEvidence,hex:c.mapContext.current.coordinate,quarter:c.clock.quarter,bytes:Buffer.byteLength(JSON.stringify(c.mapContext)),guidance:body.messages[0].content.includes('Prior AI assertions are proof only')})+'\n');
 return new Response(JSON.stringify({id:'controlled-provenance',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(reply)}}]}),{headers:{'content-type':'application/json','x-request-id':'req_controlled_provenance'}});
};
