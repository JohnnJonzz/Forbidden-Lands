import { getGameplayRepository } from '@/server/gameplay/runtime';
import { gameplayPrincipal } from '@/server/character-access';
import { mutationDenial } from '@/server/mutation-authority';
import { talentOptions, applyTalent, talentCommand } from '@/server/gameplay/roll-talents';
export const runtime = 'nodejs';
export async function GET(request: Request) { try {
    const q = new URL(request.url).searchParams, c = { campaignId: q.get('campaignId') ?? '', actorId: q.get('actorId') ?? '', rollId: q.get('rollId') ?? '' };
    return Response.json(talentOptions(getGameplayRepository(), c, gameplayPrincipal(request, c.campaignId, c.actorId)), { headers: { 'Cache-Control': 'no-store' } });
}
catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 409 });
} }
export async function POST(request: Request) { const denied = mutationDenial(request); if (denied)
    return denied; try {
    const c = talentCommand.parse(await request.json());
    return Response.json(applyTalent(getGameplayRepository(), c, gameplayPrincipal(request, c.campaignId, c.actorId)), { headers: { 'Cache-Control': 'no-store' } });
}
catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 409 });
} }
