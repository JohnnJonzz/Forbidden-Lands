import type { SqliteCampaignRepository } from "../sqlite";
export function simpleMode(repo: SqliteCampaignRepository, id: string) {
  return (
    repo.db
      .prepare("SELECT value FROM application_meta WHERE key=?")
      .get("phase72:" + id)?.value === "simple-ai-gm"
  );
}
export function rejectProcedural(repo: SqliteCampaignRepository, id: string) {
  if (simpleMode(repo, id))
    throw Error(
      "Procedural gameplay is disabled in Simplified AI GM mode. Use conversation, normal sheet dice or the Table GM controls.",
    );
}
