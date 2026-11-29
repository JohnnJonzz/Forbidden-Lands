import {narrateTransition} from "@/server/gameplay/transition-narration";
import { NextResponse } from "next/server";
import { getGameplayRepository } from "@/server/gameplay/runtime";
import {
  gameplayPrincipal,
  requireCharacterAccess,
} from "@/server/character-access";
import { mutationDenial } from "@/server/mutation-authority";
import { rollCommandSchema } from "@/lib/gameplay-rolls";
import { executeRoll, rollQueueForPrincipal } from "@/server/gameplay/roll-engine";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const q = new URL(request.url).searchParams,
      id = q.get("campaignId") ?? "",
      actor = q.get("actorId") ?? "";
    requireCharacterAccess(gameplayPrincipal(request, id, actor), id, actor);
    return NextResponse.json(rollQueueForPrincipal(getGameplayRepository(), id,gameplayPrincipal(request,id,actor)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Queue unavailable" },
      { status: 403 },
    );
  }
}
export async function POST(request: Request) {
  const denied = mutationDenial(request);
  if (denied) return denied;
  try {
    const c = rollCommandSchema.parse(await request.json());
    const result = executeRoll(
        getGameplayRepository(),
        c,
        gameplayPrincipal(request, c.campaignId, c.actorId),
      );
    await narrateTransition(getGameplayRepository(),c.campaignId);
    return NextResponse.json({...result,queue:rollQueueForPrincipal(getGameplayRepository(),c.campaignId,gameplayPrincipal(request,c.campaignId,c.actorId))});
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Dice operation failed" },
      { status: 409 },
    );
  }
}
