import type { SqliteCampaignRepository } from "../sqlite";
import type { CharacterPrincipal } from "../character-access";
import { retrieveRules, citationsFor } from "./retrieval";
export function sharedRules(
  repo: SqliteCampaignRepository,
  id: string,
  input: string,
  actor: string,
  p: CharacterPrincipal | null,
) {
  const r = retrieveRules(repo, id, input, "chat", {
    preferOriginal: true,
    characterId: actor,
    principal: p,
  });
  const tier = (x: (typeof r.passages)[number]) =>
    ("overrideApplicable" in x && x.overrideApplicable) ||
    (!("sourceType" in x) && x.category === "House Rules")
      ? 0
      : "sourceType" in x
        ? 2
        : 1;
  const passages = [...r.passages].sort((a, b) => tier(a) - tier(b));
  return {
    requested: r.requested,
    references: passages.map((x) => ({
      documentId: x.documentId,
      chunkId: x.chunkId,
      title: x.title,
      category: x.category,
      classification:
        x.category === "House Rules"
          ? "Campaign house rule"
          : "sourceType" in x
            ? "Curated interpretation aid"
            : "Indexed PDF source",
      page: x.startPage,
      endPage: x.endPage,
      text: x.text,
      sourceType: "sourceType" in x ? x.sourceType : "pdf",
      ...("sourceReference" in x
        ? {
            sourceReference: x.sourceReference,
            headingPath: x.headingPath,
            overrideApplicable: x.overrideApplicable,
            overrideScope: x.overrideScope,
          }
        : {}),
    })),
    policy: r.notice,
    citations: citationsFor(r),
    missing: r.planner?.missingTopics ?? [],
  };
}
