import { isTrustedLocalRequest } from "../local-play";
import { requestPrincipal } from "../character-access";
import { tableGM } from "../narrative/authority";
import { getLocalRepository } from "../sqlite";
import { isGM, requireGM } from "../ai/config";
export function libraryAuthorized(request: Request, campaignId: string) {
  if (isGM(request.headers.get("x-ravenland-gm-token"))) return true;
  const p = isTrustedLocalRequest(request)
    ? {
        playerId: "trusted-local",
        mode: "trusted-local" as const,
        grants: [{ campaignId, characterIds: [] }],
      }
    : requestPrincipal(request);
  if (!p) return false;
  return tableGM(getLocalRepository(), campaignId, p).isTableGM;
}
export function requireLibraryGM(request: Request, campaignId: string) {
  if (!libraryAuthorized(request, campaignId))
    requireGM(request.headers.get("x-ravenland-gm-token"));
}
