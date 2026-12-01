import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { knowledgeFixture } from "./campaign-knowledge-fixture";
import { adoptDailyChronicle } from "../scripts/phase7-daily-chronicle";
import { writeStationarySession } from "../src/server/gameplay/completion";
export const narrative =
  "Elyanna watched the Dark Forest while her companions slept. A fox crossed the roots beyond their fire, then slipped away. She returned to camp and carved delicate leaf motifs into a walking stick. Its beauty lay in patient work; no magical property was established. The merchant’s caravan story remained an unverified claim, and Rose’s suspicion remained unresolved.";
export async function chronicleFixture(directory?: string) {
  const f = await knowledgeFixture(directory);
  adoptDailyChronicle(f.p.root, join(f.root, "backup"));
  const s = structuredClone(f.repo.get(f.id)!.session);
  const date = s.campaign.date;
  s.messages.push(
    {
      id: randomUUID(),
      role: "gm",
      author: "AI Game Master",
      text: "Elyanna sees a fox in the Dark Forest, returns to camp, and carves a walking stick with delicate leaf motifs. No equipment change is recorded.",
      sceneContext: { date, quarter: "Evening", hex: "V09", activityId: null },
    },
    {
      id: randomUUID(),
      role: "player",
      author: "Rose",
      text: "Rose suspects the merchant’s missing caravan claim is a lie.",
      sceneContext: { date, quarter: "Night", hex: "V09", activityId: null },
    },
    {
      id: randomUUID(),
      role: "player",
      author: "Rose",
      text: "Pending dice: eight resource notifications",
      sceneContext: { date, quarter: "Night", hex: "V09", activityId: null },
    },
    {
      id: randomUUID(),
      role: "gm",
      author: "GM",
      text: "OTHER_DAY_MARKER climbing an icy mountain.",
      sceneContext: {
        date: "12th Springrise, 1165",
        quarter: "Morning",
        hex: "U08",
        activityId: null,
      },
    },
  );
  s.journey ??= {
    assignments: { leader: null, watch: null },
    mode: "On foot",
    modeDetails: "",
    activePlan: null,
    travelHistory: [],
    activities: [],
    log: [],
    weather: {
      forDescription: "Clear",
      source: "Manual",
      unverifiedEffects: "",
      updatedAt: new Date().toISOString(),
    },
  };
  s.journey.log.push({
    id: randomUUID(),
    kind: "travel",
    summary: "The party reached V09 from V08.",
    before: { date, quarter: "Evening", hex: "V08" },
    after: { date, quarter: "Evening", hex: "V09" },
    at: new Date().toISOString(),
  });
  s.campaign.quarter = "Night";
  f.repo.db.exec("BEGIN IMMEDIATE");
  writeStationarySession(f.repo, f.id, s);
  f.repo.db.exec("COMMIT");
  return { ...f, date };
}

export async function readyNight(
  f: Awaited<ReturnType<typeof chronicleFixture>>,
  consume = true,
  nightPlan = "Edrus sleeps, Grogahx sleeps, Rose sleeps, and Elyanna sleeps.",
) {
  const { executeRoll } = await import("../src/server/gameplay/roll-engine");
  const s = structuredClone(f.repo.get(f.id)!.session);
  s.campaign.quarter = "Evening";
  f.repo.db.exec("BEGIN IMMEDIATE");
  writeStationarySession(f.repo, f.id, s);
  f.repo.db.exec("COMMIT");
  f.plan();
  function dice(ch: string, expression: any, extra: object = {}) {
    return f.command({
      operation: "roll",
      actorId: ch,
      requestId: null,
      expression,
      ...extra,
    });
  }
  for (const q of f.all().filter((q) => q.expression?.kind === "pool"))
    executeRoll(
      f.repo,
      dice(q.characterId, q.expression),
      f.principal,
      f.file,
      () => 6,
    );
  f.quarter({ operation: "complete" });
  f.plan(nightPlan);
  if (consume)
    for (const ch of f.repo.get(f.id)!.session.characters)
      for (const resource of ["food", "water"])
        executeRoll(
          f.repo,
          dice(ch.id, { kind: "dice", expression: "D8" }, { resource }),
          f.principal,
          f.file,
          () => 2,
        );
}
