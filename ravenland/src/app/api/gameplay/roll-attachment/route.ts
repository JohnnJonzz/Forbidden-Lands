import {getGameplayRepository} from '@/server/gameplay/runtime';
import {gameplayPrincipal} from '@/server/character-access';
import {chatRoll} from '@/server/gameplay/chat-rolls';
import {AIError} from '@/server/ai/config';
export const runtime='nodejs';
export async function GET(request:Request){try{
 const q=new URL(request.url).searchParams,id=q.get('campaignId')??'',characterId=q.get('characterId')??'';
 const result=chatRoll(getGameplayRepository(),id,characterId,q.get('rollId')??'',gameplayPrincipal(request,id,characterId));
 return Response.json({rollId:result.rollId,characterId:result.characterId,summary:result.summary},{headers:{'Cache-Control':'no-store'}});
}catch(e){return Response.json({error:(e as Error).message},{status:e instanceof AIError?e.status:409});}}
