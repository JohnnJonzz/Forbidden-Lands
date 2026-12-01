import { getGameplayRepository } from "@/server/gameplay/runtime";
import { gameplayPrincipal } from "@/server/character-access";
import { mutationDenial } from "@/server/mutation-authority";
import { simpleAction } from "@/server/gameplay/simple-actions";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const denied = mutationDenial(request);
  if (denied) return denied;
  try {
    const c = await request.json();
    return Response.json(
      simpleAction(
        getGameplayRepository(),
        c,
        gameplayPrincipal(request, c.campaignId, c.actorId),
      ),
    );
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 409 });
  }
}
