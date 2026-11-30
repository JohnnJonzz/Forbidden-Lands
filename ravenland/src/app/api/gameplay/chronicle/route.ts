import {getGameplayRepository} from '@/server/gameplay/runtime';
import {gameplayPrincipal} from '@/server/character-access';
import {mutationDenial} from '@/server/mutation-authority';
import {chronicleView,executeChronicle} from '@/server/gameplay/chronicle';
export const runtime='nodejs';
export async function GET(request:Request){try{const q=new URL(request.url).searchParams,id=q.get('campaignId')??'',actor=q.get('actorId')??'';return Response.json(chronicleView(getGameplayRepository(),id,actor,gameplayPrincipal(request,id,actor),q.get('date')??undefined),{headers:{'Cache-Control':'no-store'}});}catch(e){return Response.json({error:(e as Error).message},{status:403});}}
export async function POST(request:Request){const denied=mutationDenial(request);if(denied)return denied;try{const c=await request.json();return Response.json(await executeChronicle(getGameplayRepository(),c,gameplayPrincipal(request,c.campaignId,c.actorId)));}catch(e){return Response.json({error:(e as Error).message},{status:409});}}
