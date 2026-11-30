import { getGameplayRepository } from "@/server/gameplay/runtime";
import { gameplayPrincipal } from "@/server/character-access";
import { mutationDenial } from "@/server/mutation-authority";
import {
  sharedView,
  submitBatch,
  autoCollectShared,
} from "@/server/gameplay/shared-play";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const q = new URL(request.url).searchParams,
      id = q.get("campaignId") ?? "",
      actor = q.get("actorId") ?? "";
    return Response.json(
      sharedView(
        getGameplayRepository(),
        id,
        actor,
        gameplayPrincipal(request, id, actor),
      ),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 403 });
  }
}
export async function POST(request: Request) {
  const denied = mutationDenial(request);
  if (denied) return denied;
  try {
    const c = await request.json();
    const principal = gameplayPrincipal(request, c.campaignId, c.actorId);
    const result = await submitBatch(getGameplayRepository(), c, principal);
    if (c.operation === "share")
      await autoCollectShared(getGameplayRepository(), c.campaignId, principal);
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 409 });
  }
}
