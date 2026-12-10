import { requireProfile } from '@/server/gameplay/profile';
import { getGameplayRepository } from '@/server/gameplay/runtime';
import { gameplayPrincipal } from '@/server/character-access';
import { mutationDenial } from '@/server/mutation-authority';
import { privateCharacterRecord } from '@/server/creatures/context';
import { executeEnvironment, environmentCommand } from '@/server/transitions/commands';
import { simpleMode } from '@/server/gameplay/simple-mode';
export const runtime = 'nodejs';
// Same reviewed weather service and Table GM controls; no legacy activity mutation.
export async function POST(request: Request) {
    const denied=mutationDenial(request);if(denied)return denied;
    try {
        const c=environmentCommand.parse(await request.json()),repo=getGameplayRepository();
        if(requireProfile(repo).campaignId!==c.campaignId||!simpleMode(repo,c.campaignId)||!['manual-weather','activate-hex-flower','adjust-hex-flower'].includes(c.operation))
            throw Error('This endpoint supports only reviewed weather rulings in Simplified AI GM mode.');
        const result=executeEnvironment(repo,c,gameplayPrincipal(request,c.campaignId,c.actorId));
        return Response.json({...result,record:privateCharacterRecord(request,result.record)});
    } catch(e) {return Response.json({error:(e as Error).message},{status:400});}
}
