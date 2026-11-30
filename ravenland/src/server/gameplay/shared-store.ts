import { dueNeeds } from "../../lib/activities";
import type { SqliteCampaignRepository } from "../sqlite";
export function sharedEnabled(repo: SqliteCampaignRepository, id: string) {
  return (
    !!repo.db
      .prepare("SELECT 1 FROM sqlite_master WHERE name='phase7_shared_mode'")
      .get() &&
    !!repo.db
      .prepare("SELECT 1 FROM phase7_shared_mode WHERE campaign_id=?")
      .get(id)
  );
}
export function sharedBaseline(
  repo: SqliteCampaignRepository,
  id: string,
): string[] {
  if (!sharedEnabled(repo, id)) return [];
  return JSON.parse(
    String(
      repo.db
        .prepare(
          "SELECT baseline_rolls FROM phase7_shared_mode WHERE campaign_id=?",
        )
        .get(id)!.baseline_rolls,
    ),
  );
}
export function needsCheckpoint(s: import("../../lib/types").Session) {
  return s.activityState?.settings.checkpoint ?? "Night";
}
export function sharedNeeds(
  repo: SqliteCampaignRepository,
  id: string,
  run: string,
) {
  const s = repo.get(id)!.session;
  return s.characters.flatMap((c) =>
    (["food", "water"] as const)
      .filter(
        (resource) =>
          !repo.db
            .prepare(
              "SELECT 1 FROM phase7_shared_consumption WHERE campaign_id=? AND run_id=? AND date=? AND character_id=? AND resource=?",
            )
            .get(id, run, s.campaign.date, c.id, resource) &&
          !s.activityState?.needs.some(
            (n) =>
              n.date === s.campaign.date &&
              n.characterId === c.id &&
              n.resource === resource &&
              n.status === "Satisfied",
          ),
      )
      .map((resource) => ({ characterId: c.id, name: c.name, resource })),
  );
}
export function sharedCompletionIntent(text: string, quarter: string) {
  if (
    /[?]|\b(?:not|never|don.t|yesterday|tomorrow|maybe|if|can we|could we)\b/i.test(
      text,
    )
  )
    return null;
  const v = text.trim().replace(/[.!]+$/, "");
  const next = ["Morning", "Day", "Evening", "Night"][
    (["Morning", "Day", "Evening", "Night"].indexOf(quarter) + 1) % 4
  ];
  const finish =
    /^(?:please )?(?:return to camp and )?(?:complete|finish|close) (?:the |this |current )?(?:(Morning|Day|Evening|Night)(?: quarter[- ]day)?|quarter[- ]?day|quarter)$/i.exec(
      v,
    );
  const advance =
    /(?:^|[.!]\s*)(?:please )?advance to (Morning|Day|Evening|Night)$/i.exec(v);
  if (!finish && !advance) return null;
  const declared = /everything for (?:the )?(Morning|Day|Evening|Night)/i.exec(
    v,
  );
  if (
    (declared && declared[1].toLowerCase() !== quarter.toLowerCase()) ||
    (finish?.[1] && finish[1].toLowerCase() !== quarter.toLowerCase())
  )
    return { error: "Only the current " + quarter + " can be completed." };
  if (advance && advance[1].toLowerCase() !== next.toLowerCase())
    return { error: "The next legal transition is " + next + "." };
  return { error: null };
}

export function sharedNeedsDue(s: import("../../lib/types").Session) {
  return s.activityState ? dueNeeds(s) : s.campaign.quarter === "Night";
}
export function sharedSatisfied(
  repo: SqliteCampaignRepository,
  id: string,
  run: string,
  char: string,
  resource: string,
) {
  const s = repo.get(id)!.session;
  return (
    !!repo.db
      .prepare(
        "SELECT 1 FROM phase7_shared_consumption WHERE campaign_id=? AND run_id=? AND date=? AND character_id=? AND resource=? AND json_extract(details,'$.status')='satisfied'",
      )
      .get(id, run, s.campaign.date, char, resource) ||
    !!s.activityState?.needs.some(
      (n) =>
        n.date === s.campaign.date &&
        n.characterId === char &&
        n.resource === resource &&
        n.status === "Satisfied",
    )
  );
}
export function satisfySharedNeed(
  repo: SqliteCampaignRepository,
  id: string,
  run: string,
  char: string,
  resource: string,
) {
  repo.db
    .prepare(
      "UPDATE phase7_conditions SET state_json=json_set(state_json,'$.status','cleared') WHERE campaign_id=? AND run_id=? AND character_id=? AND condition_key=?",
    )
    .run(id, run, char, resource === "food" ? "hunger" : "thirst");
  const row = repo.db
    .prepare(
      "SELECT d.activity_id,d.payload_json FROM phase7_quarter_decisions d JOIN phase7_campaigns c ON c.current_activity_id=d.activity_id WHERE c.campaign_id=? AND d.decision_key='daily-needs'",
    )
    .get(id);
  if (row) {
    const payload = JSON.parse(String(row.payload_json));
    payload.unmet = (payload.unmet ?? []).filter(
      (n: any) => n.characterId !== char || n.resource !== resource,
    );
    repo.db
      .prepare(
        "UPDATE phase7_quarter_decisions SET payload_json=? WHERE activity_id=? AND decision_key='daily-needs'",
      )
      .run(JSON.stringify(payload), row.activity_id);
  }
}
