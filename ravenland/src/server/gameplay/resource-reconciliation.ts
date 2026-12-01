import type { SqliteCampaignRepository } from "../sqlite";
import type { Session } from "../../lib/types";
import { requests, putRequest, currentActivity } from "./roll-store";
import { testRun } from "./test-runs";
import { sameDay } from "../../lib/calendar";
export function committedConsumption(
  repo: SqliteCampaignRepository,
  id: string,
  s: Session,
  char: string,
  resource: "food" | "water",
) {
  const run = testRun(repo, id)!.id,
    row = repo.db
      .prepare(
        "SELECT receipt_id,details FROM phase7_shared_consumption WHERE campaign_id=? AND run_id=? AND date=? AND character_id=? AND resource=?",
      )
      .get(id, run, s.campaign.date, char, resource);
  if (!row) return null;
  const details = JSON.parse(String(row.details)),
    card = s.dice?.find((d) => d.id === row.receipt_id),
    u = card?.metadata.utility;
  if (
    details.status !== "satisfied" ||
    !card ||
    card.characterId !== char ||
    card.phase7?.resource !== resource ||
    card.phase7.runId !== run ||
    !card.phase7.clock ||
    !sameDay(
      card.phase7.clock.date,
      s.campaign.date,
      s.environment?.calendar,
    ) ||
    u?.kind !== "Custom" ||
    u.faces.length !== 1 ||
    u.total !== u.faces[0] ||
    u.expression !== details.before
  )
    return null;
  const steps = ["None", "D6", "D8", "D10", "D12"],
    index = steps.indexOf(details.before);
  if (
    index < 1 ||
    u.total < 1 ||
    u.total > Number(details.before.slice(1)) ||
    details.after !== (u.total <= 2 ? steps[index - 1] : steps[index])
  )
    return null;
  return {
    rollId: card.id,
    before: String(details.before),
    after: String(details.after),
    value: u.total,
    source: details.source ?? "typed-resource-service",
    date: s.campaign.date,
  };
}
export function retireSatisfiedDailyRequests(
  repo: SqliteCampaignRepository,
  id: string,
  s: Session,
  actor: string,
) {
  if (!repo.db.isTransaction)
    throw Error("Resource reconciliation requires an existing transaction.");
  const activity = currentActivity(repo, id);
  if (
    !activity ||
    !sameDay(activity.clockRef.date, s.campaign.date, s.environment?.calendar)
  )
    return { retired: 0, review: [] as string[] };
  let retired = 0;
  const review: string[] = [];
  for (const q of requests(repo, id).filter(
    (q) =>
      q.activityId === activity.id &&
      q.status !== "superseded" &&
      ["daily-food", "daily-water"].includes(q.procedure),
  )) {
    const resource = q.procedure === "daily-food" ? "food" : "water",
      receipt = committedConsumption(repo, id, s, q.characterId, resource);
    if (!receipt) {
      review.push(
        (s.characters.find((c) => c.id === q.characterId)?.name ??
          q.characterId) +
          " — " +
          resource +
          ": no unambiguous committed resource receipt. Review the existing saved result; an unrelated die is not consumption.",
      );
      continue;
    }
    q.status = "superseded";
    q.revision++;
    q.updatedAt = new Date().toISOString();
    q.audit.push({
      operationId: receipt.rollId,
      actorId: actor,
      action: "shared-consumption-reconciliation",
      reason:
        "Existing committed " +
        resource +
        " receipt " +
        receipt.rollId +
        " for " +
        receipt.date +
        " supersedes this duplicate daily check. No resource effect replayed.",
      at: new Date().toISOString(),
    });
    putRequest(repo, q);
    retired++;
  }
  return { retired, review };
}

export function confirmExistingConsumption(
  repo: SqliteCampaignRepository,
  id: string,
  s: Session,
  rollId: string,
  resource: "food" | "water",
  actor: string,
  reason: string,
) {
  if (!repo.db.isTransaction)
    throw Error("Confirmation requires a transaction.");
  const run = testRun(repo, id)!.id,
    card = s.dice?.find((d) => d.id === rollId),
    u = card?.metadata.utility;
  if (
    !card?.phase7 ||
    card.phase7.runId !== run ||
    !card.phase7.clock ||
    !sameDay(
      card.phase7.clock.date,
      s.campaign.date,
      s.environment?.calendar,
    ) ||
    u?.kind !== "Custom" ||
    u.faces.length !== 1 ||
    !/^D(6|8|10|12)$/.test(u.expression) ||
    u.faces[0] !== u.total
  )
    throw Error(
      "This result lacks unambiguous current-day, character and single-resource-die provenance. Do not guess or replay it.",
    );
  if (card.phase7.resource && card.phase7.resource !== resource)
    throw Error("This saved roll already identifies another resource.");
  const steps = ["None", "D6", "D8", "D10", "D12"],
    index = steps.indexOf(u.expression),
    after = u.total <= 2 ? steps[index - 1] : steps[index],
    ch = s.characters.find((ch) => ch.id === card.characterId)!;
  if (
    !ch ||
    u.total < 1 ||
    u.total > Number(u.expression.slice(1)) ||
    String(ch.sheet?.[("res-" + resource) as "res-food"]) !== after
  )
    throw Error(
      "The saved result and current resource die do not corroborate an already-applied effect. Review the actual history; no die was changed.",
    );
  if (
    repo.db
      .prepare(
        "SELECT 1 FROM phase7_shared_consumption WHERE campaign_id=? AND run_id=? AND date=? AND character_id=? AND resource=?",
      )
      .get(id, run, s.campaign.date, ch.id, resource)
  )
    throw Error(
      "This daily requirement already has a recorded decision. Review it instead of replacing it.",
    );
  card.phase7.resource = resource;
  card.phase7.label = resource;
  card.phase7.revision++;
  repo.db
    .prepare("INSERT INTO phase7_shared_consumption VALUES (?,?,?,?,?,?,?)")
    .run(
      id,
      run,
      s.campaign.date,
      ch.id,
      resource,
      card.id,
      JSON.stringify({
        status: "satisfied",
        before: u.expression,
        after,
        source: "table-gm-confirmed-existing-effect",
        authorizedBy: actor,
        reason,
      }),
    );
  return retireSatisfiedDailyRequests(repo, id, s, actor);
}
