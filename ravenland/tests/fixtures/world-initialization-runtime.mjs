// Controlled SDK transport. Only the browser acceptance launcher loads this file.
import {appendFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const prior=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
  const req=input instanceof Request?input:new Request(input,init);
  if(new URL(req.url).hostname!=='api.openai.com')return prior(input,init);
  const body=await req.json(), c=JSON.parse(body.messages.at(-1).content);
  const transition=c.worldTransition;
  const foundations=c.worldState?.privateSettlementFoundations?.[0];
  const facts=foundations?JSON.parse(foundations.summary):null;
  const npc=facts?.inhabitants?.[0]?.name??'The old scout';
  let text;
  if(transition){
    const db=new DatabaseSync(process.env.RAVENLAND_DB_PATH,{readOnly:true});
    try{
      const session=JSON.parse(db.prepare('SELECT public_state FROM campaigns WHERE id=?').get(process.env.RAVENLAND_WORLD_CAMPAIGN).public_state);
      if(session.campaign.hex!==transition.clock.hex||transition.locationId&&!session.locations?.some(l=>l.id===transition.locationId))throw Error('Provider received an uncommitted world operation.');
    }finally{db.close();}
    text=transition.moved
      ? transition.locationId?`At ${transition.location.name} (${transition.destination.hex}), ${npc} catches the bell rope as smoke seeps from the locked storehouse. A child claims someone is trapped inside, while armed villagers insist it stay barred. You can intervene, hear the witnesses, or follow the retreating wagon. What do you do?`
        :`You stand among the ${transition.destination.terrain.toLowerCase()} at ${transition.destination.hex}. Fresh bootprints stop beside a toppled boundary stone; a torn red cord is caught beneath it. No village is visible. What draws your attention?`
      :`${transition.location.name} is recorded at ${transition.destination.hex}, a rumored settlement beyond your current camp. The party remains at ${transition.clock.hex}; no visit or journey has occurred.`;
  }else text=`${npc} remembers the locked storehouse and lowers their voice: the bell was cut before the smoke appeared. They wait beside the rope for your reply.`;
  appendFileSync(process.env.RAVENLAND_WORLD_MODEL_LOG,JSON.stringify({input:c.input,hex:c.clock.hex,location:c.clock.location,worldCommitted:transition?.status==='committed',moved:transition?.moved??false,npc,contextBytes:Buffer.byteLength(JSON.stringify(c)),systemHasOpening:body.messages[0].content.includes('specific danger'),provider:'controlled'})+'\n');
  if(c.input.includes('[fail-provider]'))return new Response(JSON.stringify({error:{message:'Controlled provider unavailable',type:'server_error'}}),{status:503,headers:{'content-type':'application/json','x-request-id':'req_controlled_world_failure'}});
  return new Response(JSON.stringify({id:'controlled-world',object:'chat.completion',created:1,model:'controlled',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text})}}]}),{headers:{'content-type':'application/json','x-request-id':'req_controlled_world'}});
};
