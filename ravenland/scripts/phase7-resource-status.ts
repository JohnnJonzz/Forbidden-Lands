import { resolve } from "node:path";
import { readProfile, profileFile } from "../src/server/gameplay/profile";
import { SqliteCampaignRepository } from "../src/server/sqlite";
import { displayDate } from "../src/lib/calendar";
export function resourceStatus(directory: string) {
  const p = readProfile(profileFile(resolve(directory))),
    repo = new SqliteCampaignRepository(p.database, { readOnly: true });
  try {
    repo.db.exec("BEGIN");
    const s = repo.get(p.campaignId)!.session,
      has = (name: string) =>
        !!repo.db
          .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
          .get(name);
    const ledger = has("phase7_shared_consumption")
      ? repo.db
          .prepare(
            "SELECT date,character_id,resource,receipt_id,details FROM phase7_shared_consumption WHERE campaign_id=?",
          )
          .all(p.campaignId)
          .map((row) => {
            const d = JSON.parse(String(row.details));
            return {
              date: row.date,
              characterId: row.character_id,
              resource: row.resource,
              rollId: row.receipt_id,
              status: d.status,
              before: d.before ?? null,
              after: d.after ?? null,
              source:
                d.source ??
                (d.before && d.after
                  ? "typed-resource-service"
                  : "recorded-needs-decision"),
            };
          })
      : [];
    const sent = has("phase7_shared_submissions")
      ? repo.db
          .prepare(
            "SELECT roll_id,batch_id FROM phase7_shared_submissions WHERE campaign_id=?",
          )
          .all(p.campaignId)
      : [];
    const activities = new Map(
      has("phase7_activities")
        ? repo.db
            .prepare(
              "SELECT id,state_json FROM phase7_activities WHERE campaign_id=?",
            )
            .all(p.campaignId)
            .map((row) => [
              String(row.id),
              JSON.parse(String(row.state_json)).clockRef,
            ])
        : [],
    );
    const pending = has("phase7_roll_requests")
      ? repo.db
          .prepare(
            "SELECT state_json FROM phase7_roll_requests WHERE campaign_id=?",
          )
          .all(p.campaignId)
          .map((row) => JSON.parse(String(row.state_json)))
          .filter(
            (q) =>
              ["daily-food", "daily-water"].includes(q.procedure) &&
              q.status !== "superseded",
          )
          .map((q) => ({
            id: q.id,
            characterId: q.characterId,
            procedure: q.procedure,
            status: q.status,
            rollId: q.savedRollId,
            clock: activities.get(q.activityId) ?? null,
          }))
      : [];
    return {
      readOnly: true,
      campaignId: p.campaignId,
      clock: {
        date: s.campaign.date,
        displayDate: displayDate(s.campaign.date, s.environment?.calendar),
        quarter: s.campaign.quarter,
        hex: s.campaign.hex,
      },
      sharedConsumptionAdopted: has("phase7_shared_consumption"),
      party: s.characters.map((ch) => ({
        id: ch.id,
        name: ch.name,
        food: ch.sheet?.["res-food"],
        water: ch.sheet?.["res-water"],
        cold: ch.sheet?.["cond-cold"],
      })),
      pendingDailyChecks: pending,
      consumption: ledger,
      savedResourceCandidates: (s.dice ?? [])
        .filter(
          (d) =>
            d.phase7?.resource ||
            d.metadata.utility?.kind === "Resource" ||
            (d.metadata.utility?.kind === "Custom" &&
              /^D(6|8|10|12)$/.test(d.metadata.utility.expression)),
        )
        .slice(-64)
        .map((d) => {
          const u = d.metadata.utility;
          return {
            rollId: d.id,
            characterId: d.characterId,
            runId: d.phase7?.runId ?? null,
            clock: d.phase7?.clock ?? null,
            declaredResource:
              d.phase7?.resource ??
              (u?.kind === "Resource" ? u.resource : null),
            die:
              u?.kind === "Custom"
                ? u.expression
                : u?.kind === "Resource"
                  ? "D" + u.sides
                  : null,
            faces:
              u?.kind === "Custom"
                ? u.faces
                : u?.kind === "Resource"
                  ? [u.value]
                  : [],
            effectReceipts: ledger.filter((r) => r.rollId === d.id),
            submittedToGMBatches: sent
              .filter((r) => r.roll_id === d.id)
              .map((r) => r.batch_id),
          };
        }),
    };
  } finally {
    if (repo.db.isTransaction) repo.db.exec("ROLLBACK");
    repo.close();
  }
}
if (process.argv[1]?.endsWith("phase7-resource-status.ts"))
  try {
    const args = process.argv.slice(2);
    if (args.length !== 2 || args[0] !== "--directory")
      throw Error(
        "Use --directory <existing-profile-directory>. This command is read-only.",
      );
    console.log(JSON.stringify(resourceStatus(args[1]), null, 2));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
