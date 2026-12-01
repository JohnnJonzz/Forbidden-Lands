"use client";
import { useEffect, useState, useRef } from "react";
import { useCampaign } from "@/hooks/use-campaign";
import { SheetEmbed } from "./sheet-embed";
import { Phase7InjuryReview } from "./phase7-injury-review";
import { GameplayRolls } from "./gameplay-rolls";
import type { gameplayView } from "@/server/gameplay/service";
import type { DiceInput } from "@/lib/dice/schema";
import type { DiceSpec } from "@/lib/gameplay-rolls";
import styles from "./gameplay-app.module.css";
export function Phase7CharacterWindow({
  campaignId,
  characterId,
}: {
  campaignId: string;
  characterId: string;
}) {
  const storage = useCampaign(campaignId),
    [view, setView] = useState<ReturnType<typeof gameplayView> | null>(null),
    [injuryId, setInjuryId] = useState<string | null>(null),
    [error, setError] = useState("");
  const pending = useRef(new Map<string, unknown>());
  const character = storage.record?.session.characters.find(
    (c) => c.id === characterId,
  );
  async function refresh() {
    try {
      const response = await fetch(
          "/api/gameplay?" +
            new URLSearchParams({ campaignId, actorId: characterId }),
          { cache: "no-store" },
        ),
        data = await response.json();
      if (!response.ok) throw Error(data.error);
      setView((old) => {
        if (old?.run?.id && old.run.id !== data.run?.id) {
          setError(
            "The test run changed. Reload this character window before any further action.",
          );
          return old;
        }
        return data;
      });
    } catch (e) {
      setError(String(e));
    }
  }
  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 1800);
    return () => clearInterval(id);
  }, [campaignId, characterId]);
  async function onDice(
    input:
      | DiceInput
      | {
          type: "phase7";
          expression: DiceSpec;
          rollId: string;
          binding?: { requestId: string | null; revision: number | null };
          resource?: "food" | "water" | "arrows" | "torches";
        },
    operationId: string,
  ) {
    await storage.waitForSaves();
    if (pending.current.has(operationId))
      return send(pending.current.get(operationId), operationId);
    const response = await fetch(
        "/api/gameplay?" +
          new URLSearchParams({ campaignId, actorId: characterId }),
        { cache: "no-store" },
      ),
      v = (await response.json()) as ReturnType<typeof gameplayView>;
    if (view?.run?.id !== v.run?.id)
      throw Error(
        "This test run changed. Reload this character window before rolling or editing the new run.",
      );
    if ((!v.simpleMode && !v.activity && !v.completion) || !v.rolls)
      throw Error("Save the current Phase 7 activity first.");
    let request = null,
      expression: DiceSpec | undefined,
      rollId: string | undefined,
      operation = "roll";
    if (input.type === "create" || input.type === "phase7") {
      if (input.type === "phase7") {
        expression = input.expression;
        rollId = input.rollId;
      } else {
        rollId = input.roll.id;
        const utility = input.metadata.utility;
        if (utility) {
          if (utility.kind === "Resource")
            throw Error(
              "Resource consumption is not connected to the 7.0B tray; miscellaneous dice never spend resources.",
            );
          expression = {
            kind: "dice",
            expression:
              utility.kind === "D66"
                ? "D66"
                : utility.kind === "Custom"
                  ? utility.expression
                  : utility.faces.length === 1
                    ? "D6"
                    : utility.faces.length + "D6",
          };
        } else
          expression = {
            kind: "pool",
            attribute: input.metadata.attribute ?? "wits",
            skill: input.roll.skill,
            base: input.roll.attribute.length,
            skillDice:
              input.roll.skillDice.length * (input.roll.negativeSkill ? -1 : 1),
            gear: input.roll.gear.length,
            artifacts: input.roll.artifacts.map((d) => d.sides),
          };
      }
      const matches = v.rolls.requests.filter(
        (r) =>
          r.characterId === characterId &&
          r.status === "awaiting_roll" &&
          JSON.stringify(r.expression) === JSON.stringify(expression),
      );
      if (matches.length > 1 && !v.sharedPlay)
        throw Error(
          "Several requests match. Select the intended request in Pending Rolls.",
        );
      if (input.type === "phase7" && input.binding) {
        request = input.binding.requestId
          ? (v.rolls.requests.find((r) => r.id === input.binding!.requestId) ??
            null)
          : null;
        if (
          input.binding.requestId &&
          (!request || request.revision !== input.binding.revision)
        )
          throw Error(
            "This linked request changed. Refresh the roller before submitting.",
          );
      } else request = matches[0] ?? null;
    } else if (input.type === "push") {
      operation = "push";
      request =
        v.rolls.requests.find(
          (r) => r.savedRollId === input.rollId && r.status !== "superseded",
        ) ?? null;
      rollId = input.rollId;
      if (!request && !v.sharedPlay)
        throw Error(
          "Link this miscellaneous roll to its verified procedure before an authoritative Push.",
        );
    } else
      throw Error(
        "Use the Phase 7 queue to keep or review this result. Legacy submission is disabled.",
      );
    const body = {
      campaignId,
      activityId: v.activity?.id ?? v.run!.id,
      actorId: characterId,
      operationId,
      runId: v.run?.id,
      requestId: request?.id ?? null,
      revision: request?.revision ?? null,
      operation,
      ...(operation === "roll"
        ? {
            expression,
            rollId,
            ...(input.type === "phase7" && input.resource
              ? { resource: input.resource }
              : {}),
          }
        : { rollId }),
    };
    pending.current.set(operationId, body);
    return send(body, operationId);
  }
  async function send(body: unknown, operationId: string) {
    const result = await fetch("/api/gameplay/rolls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      value = await result.json();
    if (!result.ok) {
      if (!value.retryable) pending.current.delete(operationId);
      throw Object.assign(
        Error([value.error, value.nextAction].filter(Boolean).join(" ")),
        { code: value.code, retryable: value.retryable === true },
      );
    }
    await storage.reload(false);
    await refresh();
    const current = await (
      await fetch("/api/campaigns?id=" + campaignId, { cache: "no-store" })
    ).json();
    pending.current.delete(operationId);
    return current;
  }
  return (
    <main className={styles.shell}>
      <h1>{character?.name ?? "Character sheet"}</h1>
      <a href={`/campaigns/${campaignId}/play`}>Return to campaign</a>
      {view?.sharedPlay ? (
        <p>
          Roll normally on this sheet. Saved dice join the shared campaign
          history; related requested rolls go to the GM together.
        </p>
      ) : view?.completion ? (
        <p>
          Use the sheet’s Dice Roller for linked procedures and miscellaneous
          dice. Decisions remain in Pending Rolls; verified consequences are
          saved by the rules engine.
        </p>
      ) : (
        <p>
          Use Pending Rolls below for the verified pool and linked procedural
          dice. The sheet’s existing skill controls also save server-generated
          results; an exact single compatible request can bind automatically.
          Resource consumption and combat preparation are outside 7.0B.
        </p>
      )}
      {injuryId && view && (
        <Phase7InjuryReview
          view={view}
          characterId={characterId}
          injuryId={injuryId}
          onClose={() => setInjuryId(null)}
          onSaved={() => {
            void storage.reload(false);
            void refresh();
            setInjuryId(null);
          }}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {!view?.sharedPlay && view?.activity && view.rolls && (
        <GameplayRolls
          campaignId={campaignId}
          activity={view.activity}
          party={view.party}
          actorId={characterId}
          isTableGM={view.isTableGM}
          initial={view.rolls}
          unified={!!view.completion}
          characterId={characterId}
          onChanged={() => {
            void storage.reload(false);
            void refresh();
          }}
        />
      )}
      {character ? (
        <SheetEmbed
          character={character}
          campaignId={campaignId}
          mode="sheet"
          onChange={(id, sheet, before) =>
            storage.saveSheet(id, sheet, before, view?.run?.id)
          }
          dice={storage.record?.session.dice ?? []}
          onDice={onDice}
          phase7Roller={
            (view?.simpleMode || view?.completion) && view.rolls
              ? {
                  sharedPlay: view.sharedPlay,
                  simpleMode: view.simpleMode,
                  requests: view.rolls.requests,
                  isTableGM: view.isTableGM,
                  preferredId:
                    typeof window !== "undefined"
                      ? (new URLSearchParams(window.location.search).get(
                          "request",
                        ) ?? undefined)
                      : undefined,
                }
              : undefined
          }
          onPhase7Command={async (command) => {
            await storage.waitForSaves();
            const response = await fetch("/api/gameplay/rolls", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...command,
                campaignId,
                activityId: view!.activity!.id,
                actorId: characterId,
                operationId: crypto.randomUUID(),
                runId: view!.run!.id,
              }),
            });
            const result = await response.json();
            if (!response.ok)
              throw Error(
                [result.error, result.nextAction].filter(Boolean).join(" "),
              );
            await refresh();
            await storage.reload(false);
          }}
          onPhase7Link={async (rollId, requestId, revision, rollRevision) => {
            const response = await fetch("/api/gameplay/rolls", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  campaignId,
                  activityId: view!.activity!.id,
                  actorId: characterId,
                  operationId: crypto.randomUUID(),
                  runId: view!.run!.id,
                  operation: "link",
                  requestId,
                  revision,
                  rollId,
                  rollRevision,
                }),
              }),
              v = await response.json();
            if (!response.ok)
              throw Error([v.error, v.nextAction].filter(Boolean).join(" "));
            await refresh();
            await storage.reload(false);
          }}
          onReviewInjury={
            view?.completion && view.isTableGM
              ? (id) => setInjuryId(id)
              : undefined
          }
          onPhase7Roll={(expression, rollId, operationId, binding, resource) =>
            onDice(
              { type: "phase7", expression, rollId, binding, resource },
              operationId,
            )
          }
          legacyGameplay={false}
        />
      ) : (
        <p>{storage.error || "Loading character…"}</p>
      )}
    </main>
  );
}
