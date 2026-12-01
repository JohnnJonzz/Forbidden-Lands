import { getGameplayRepository } from "@/server/gameplay/runtime";
import { gameplayPrincipal } from "@/server/character-access";
import { mutationDenial } from "@/server/mutation-authority";
import { executeQuarter } from "@/server/gameplay/completion";
import { narrateTransition } from "@/server/gameplay/transition-narration";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const denied = mutationDenial(request);
  if (denied) return denied;
  try {
    const c = await request.json(),
      repo = getGameplayRepository(),
      result = executeQuarter(
        repo,
        c,
        gameplayPrincipal(request, c.campaignId, c.actorId),
      );
    await narrateTransition(
      repo,
      c.campaignId,
      undefined,
      undefined,
      result.completionId,
    );
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 409 });
  }
}
