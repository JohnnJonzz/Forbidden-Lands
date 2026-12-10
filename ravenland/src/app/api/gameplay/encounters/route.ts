import { readProfile, requireProfile } from '@/server/gameplay/profile';
import { SqliteCampaignRepository } from '@/server/sqlite';
import { getGameplayRepository } from '@/server/gameplay/runtime';
import { gameplayPrincipal, requireCharacterAccess } from '@/server/character-access';
import { tableGM } from '@/server/narrative/authority';
import { mutationDenial } from '@/server/mutation-authority';
import { encounterHistory, encounterPolicy } from '@/server/gameplay/encounters/store';
import { encounterCommand } from '@/server/gameplay/encounters/commands';
export const runtime='nodejs';
export async function GET(request:Request){let repo:SqliteCampaignRepository|undefined;try{const profile=readProfile();repo=new SqliteCampaignRepository(profile.database,{readOnly:true});const q=new URL(request.url).searchParams,id=q.get('campaignId')??profile.campaignId,actor=q.get('actorId')??repo.get(id)?.session.characters[0]?.id??'',p=gameplayPrincipal(request,id,actor);if(id!==profile.campaignId)throw Error('Wrong profile.');requireCharacterAccess(p,id,actor);if(!tableGM(repo,id,p).isTableGM)throw Error('Actual Table GM diagnostics only.');const history=encounterHistory(repo,id);return Response.json({readOnly:true,policy:encounterPolicy(repo,id),last:history.filter(h=>h.kind!=='incident').at(-1)??null,history:history.slice(-100)},{headers:{'Cache-Control':'no-store'}});}catch(e){return Response.json({error:(e as Error).message},{status:403});}finally{repo?.close();}}
export async function POST(request:Request){const denied=mutationDenial(request);if(denied)return denied;try{const c=await request.json(),repo=getGameplayRepository();if(requireProfile(repo).campaignId!==c.campaignId)throw Error('Wrong profile.');return Response.json(encounterCommand(repo,c,gameplayPrincipal(request,c.campaignId,c.actorId)));}catch(e){return Response.json({error:(e as Error).message},{status:400});}}
