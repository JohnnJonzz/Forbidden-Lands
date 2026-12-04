import { mutationDenial } from '@/server/mutation-authority';
import { NextResponse } from 'next/server';
import { ImageLibrary } from '@/server/images/library';
import { mapBody } from '@/server/map/http';
import { getLocalRepository, getRepository } from '@/server/sqlite';
import { gameplayPrincipal, requireCharacterAccess } from '@/server/character-access';
import { tableGM } from '@/server/narrative/authority';
import { privateCharacterRecord } from '@/server/creatures/context';
import { AIError } from '@/server/ai/config';
import { z } from 'zod';
export const runtime = 'nodejs';
export async function PATCH(request: Request) {
  const denied = mutationDenial(request);
  if (denied) return denied;
  try {
    const input = z.object({
      campaignId: z.string().uuid(), characterId: z.string().min(1).max(100),
      imageId: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
      expectedImageId: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
    }).strict().parse(await mapBody(request));
    const principal = gameplayPrincipal(request, input.campaignId, input.characterId);
    const member = principal?.grants.some(g => g.campaignId === input.campaignId);
    if (!member || !tableGM(getLocalRepository(), input.campaignId, principal).isTableGM)
      requireCharacterAccess(principal, input.campaignId, input.characterId);
    const record = new ImageLibrary().assign(input);
    return NextResponse.json({ record: privateCharacterRecord(request, record), campaigns: await getRepository().list() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Portrait could not be saved' },
      { status: e instanceof AIError ? e.status : e instanceof z.ZodError ? 400 : 409 });
  }
}
