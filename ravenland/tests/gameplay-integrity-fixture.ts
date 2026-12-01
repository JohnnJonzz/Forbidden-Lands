import { chronicleFixture, readyNight } from "./daily-chronicle-fixture";
import { writeStationarySession } from "../src/server/gameplay/completion";
import { currentActivity } from "../src/server/gameplay/roll-store";
import { queueProcedure } from "../src/server/gameplay/stationary-procedures";
import { executeRoll } from "../src/server/gameplay/roll-engine";
import { randomUUID } from "node:crypto";
export async function integrityFixture(directory?: string) {
  const f = await chronicleFixture(directory);
  {
    const s = structuredClone(f.repo.get(f.id)!.session);
    s.campaign.location = "Dark Forest";
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
  }

  await readyNight(
    f,
    false,
    "Elyanna keeps watch, Edrus sleeps, Grogahx sleeps, and Rose sleeps.",
  );
  const activity = currentActivity(f.repo, f.id)!;
  for (const q of f
    .all()
    .filter(
      (q) =>
        q.activityId === activity.id &&
        q.procedure === "watch" &&
        q.status === "awaiting_roll",
    ))
    executeRoll(
      f.repo,
      f.command({
        operation: "roll",
        actorId: q.characterId,
        requestId: null,
        expression: q.expression,
      }),
      f.principal,
      f.file,
      () => 6,
    );
  for (const ch of f.repo.get(f.id)!.session.characters)
    for (const resource of ["food", "water"])
      queueProcedure(
        f.repo,
        f.id,
        activity.id,
        ch.id,
        resource === "food" ? "daily-food" : "daily-water",
        { kind: "dice", expression: "D8" },
        [],
      );
  const s = structuredClone(f.repo.get(f.id)!.session);
  s.campaign.location = "Dark Forest";
  const rose = s.characters.find((ch) => ch.name.startsWith("Rose"))!;
  rose.sheet!["cond-cold"] = true;
  for (const m of s.messages)
    if (m.text.includes("carves a walking stick") && m.sceneContext)
      m.sceneContext.quarter = "Night";
  for (const text of [
    "The companions faced a difficult campsite among tangled roots.",
    "The Evening foraging search yielded food; recorded outcomes govern the actual supplies.",
  ])
    s.messages.push({
      id: randomUUID(),
      role: "gm",
      author: "AI Game Master",
      text,
      sceneContext: {
        date: f.date,
        quarter: "Evening",
        hex: "V09",
        activityId: null,
      },
    });
  f.repo.db.exec("BEGIN IMMEDIATE");
  writeStationarySession(f.repo, f.id, s);
  f.repo.db.exec("COMMIT");
  return f;
}
