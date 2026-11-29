import { randomUUID } from "node:crypto";
import { rollFixture } from "./phase7-roll-fixture";
import { upgradeTestRuns, testRun } from "../src/server/gameplay/test-runs";
import { upgradeCompletion } from "../src/server/gameplay/completion-upgrade";
import { executeGameplay } from "../src/server/gameplay/service";
import { executeRoll } from "../src/server/gameplay/roll-engine";
import { executeQuarter } from "../src/server/gameplay/completion";
import { currentActivity, requests } from "../src/server/gameplay/roll-store";
export async function stationaryFixture(directory?: string) {
  const f = await rollFixture(directory);
  upgradeTestRuns(f.repo, f.file);
  upgradeCompletion(f.repo, f.file);
  const rec = f.repo.get(f.id)!;
  for (const ch of rec.session.characters)
    ch.sheet = {
      ...ch.sheet,
      "skill-healing": "0",
      "skill-endurance": "0",
      "skill-crafting": "0",
    };
  f.repo.update(f.id, rec.revision, rec.session);
  const command = (extra: object = {}) => ({
    campaignId: f.id,
    actorId: f.actor,
    runId: testRun(f.repo, f.id)!.id,
    operationId: randomUUID(),
    activityId: currentActivity(f.repo, f.id)?.id ?? null,
    revision: f.repo.get(f.id)!.revision,
    ...extra,
  });
  const quarter = (extra: object) =>
    executeQuarter(f.repo, command(extra), f.principal, f.file);
  const plan = (
    text = "Edrus makes camp, Grogahx forages, Rose keeps watch, and Elyanna rests.",
  ) =>
    executeGameplay(
      f.repo,
      {
        type: "declare",
        text,
        campaignId: f.id,
        actorId: f.actor,
        runId: testRun(f.repo, f.id)!.id,
        operationId: randomUUID(),
        campaignRevision: f.repo.get(f.id)!.revision,
        activityRevision: currentActivity(f.repo, f.id)?.revision ?? null,
      },
      f.principal,
      f.file,
    );
  const find = (procedure: string) =>
    requests(f.repo, f.id).find(
      (q) =>
        q.activityId === currentActivity(f.repo, f.id)?.id &&
        q.procedure === procedure &&
        q.status !== "superseded",
    )!;
  const roll = (procedure: string, v = 6, op = "roll") => {
    const q = find(procedure);
    let n = 0;
    return executeRoll(
      f.repo,
      { ...f.command(q, op), runId: testRun(f.repo, f.id)!.id },
      f.principal,
      f.file,
      () =>
        q.expression?.kind === "dice" && q.expression.expression === "D66"
          ? ++n === 1
            ? Math.floor(v / 10)
            : v % 10
          : v,
    );
  };
  return { ...f, command, quarter, plan, find, roll };
}
