"use client";
import { DailyChronicle } from "./daily-chronicle";
import { useState } from "react";
import type { gameplayView } from "@/server/gameplay/service";
export function GameplayQuarter({
  view,
  onChanged,
}: {
  view: ReturnType<typeof gameplayView>;
  onChanged: () => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [reviewed, setReviewed] = useState(false),
    [reviewRoll, setReviewRoll] = useState(""),
    [reason, setReason] = useState(""),
    [healer, setHealer] = useState<Record<string, string>>({}),
    [food, setFood] = useState<Record<string, string>>({}),
    [gear, setGear] = useState<Record<string, string>>({}),
    [water, setWater] = useState<Record<string, string>>({});
  const [reviewChronicle, setReviewChronicle] = useState(false);
  const q = view.completion;
  if (!q) return null;
  async function command(operation: string, extra: object = {}) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const latestResponse = await fetch(
          "/api/gameplay?" +
            new URLSearchParams({
              campaignId: view.campaignId,
              actorId: view.actorId,
            }),
          { cache: "no-store" },
        ),
        latest = await latestResponse.json();
      if (!latestResponse.ok) throw Error(latest.error);
      if (
        latest.run?.id !== view.run?.id ||
        (latest.activity?.id ?? null) !== (view.activity?.id ?? null) ||
        latest.clock.quarter !== view.clock.quarter ||
        latest.clock.date !== view.clock.date
      )
        throw Error(
          "The intended activity changed. Refresh before submitting this decision.",
        );
      const r = await fetch("/api/gameplay/quarter", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            campaignId: view.campaignId,
            actorId: view.actorId,
            runId: view.run!.id,
            activityId: view.activity?.id ?? null,
            revision: latest.campaignRevision,
            operationId: crypto.randomUUID(),
            operation,
            ...extra,
          }),
        }),
        v = await r.json();
      if (!r.ok) throw Error(v.error);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="phase7-quarter" aria-label="Quarter resolution">
      <h3>
        {view.activity
          ? "Resolve " + view.clock.quarter
          : "Current quarter: " + view.clock.quarter}
      </h3>
      {q.last && (
        <p role="status">
          {q.last.packet.from.quarter} completed; now {q.last.packet.to.quarter}
          .{" "}
          <a href={"#phase7-event-" + q.last.id}>
            Read the transition narration
          </a>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!!q.conditions.length && (
        <ul aria-label="Ongoing conditions">
          {q.conditions.map((c) => (
            <li key={c.characterId + ":" + c.kind}>
              {view.party.find((p) => p.id === c.characterId)?.name}:{" "}
              {c.kind === "lice"
                ? "Lice — cannot sleep; one Agility damage per actual day until successful Healing."
                : c.kind === "hunger"
                  ? "Hungry — Strength recovery is blocked; weekly damage/deadlines follow elapsed time."
                  : c.kind === "thirst"
                    ? "Thirsty — recovery is blocked; daily damage/deadlines remain active."
                    : "Torn clothes — CRAFTING repair remains required."}
            </li>
          ))}
        </ul>
      )}
      {q.blockers.map((b) => (
        <div key={b.key}>
          <p>{b.description}</p>
          {view.isTableGM &&
            b.kind === "roll" &&
            view.rolls?.requests.some(
              (r) =>
                r.id === b.key &&
                ["clothes-repair", "lice-healing"].includes(r.procedure) &&
                !r.savedRollId,
            ) && (
              <button
                className="quiet-button"
                disabled={busy}
                onClick={() =>
                  void command(
                    view.rolls!.requests.find((r) => r.id === b.key)!
                      .procedure === "clothes-repair"
                      ? "decline-repair"
                      : "defer-treatment",
                    { requestId: b.key },
                  )
                }
              >
                {view.rolls.requests.find((r) => r.id === b.key)!.procedure ===
                "clothes-repair"
                  ? "Leave clothes torn — no repair attempt"
                  : "Defer treatment — lice remain active"}
              </button>
            )}
          {view.isTableGM &&
            b.kind === "roll" &&
            view.rolls?.requests.some(
              (r) =>
                r.id === b.key &&
                ["leeches-healing", "lice-healing"].includes(r.procedure) &&
                !r.savedRollId,
            ) && (
              <>
                <label>
                  Available party healer
                  <select
                    aria-label="Available party healer"
                    value={healer[b.key] ?? ""}
                    onChange={(e) =>
                      setHealer({ ...healer, [b.key]: e.target.value })
                    }
                  >
                    <option value="">Choose an actual able character</option>
                    {view.party.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="quiet-button"
                  disabled={busy || !healer[b.key]}
                  onClick={() =>
                    void command("healer", {
                      requestId: b.key,
                      characterId: healer[b.key],
                    })
                  }
                >
                  Use this healer for the pending procedure
                </button>
              </>
            )}

          {view.isTableGM && b.kind === "adopt" && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => setReviewed(e.target.checked)}
                />{" "}
                I reviewed the preserved saved dice and authorize their
                source-backed resolution.
              </label>
              <button
                className="quiet-button"
                disabled={!reviewed || busy}
                onClick={() => void command("adopt")}
              >
                Resolve preserved activity under Phase 7.0C
              </button>
            </>
          )}
          {view.isTableGM && b.kind === "encounter-disposition" && (
            <details>
              <summary>Encounter disposition</summary>
              <p>
                A prepared Watch roll does not establish whether an encounter
                occurs. The full Encounter Director arrives in 7.0D.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => setReviewed(e.target.checked)}
                />{" "}
                I explicitly waive only this current encounter check for
                synthetic testing.
              </label>
              <button
                className="quiet-button"
                disabled={!reviewed || busy}
                onClick={() =>
                  void command("encounter", {
                    disposition: "synthetic-waiver",
                    reason:
                      "Actual Table GM explicitly waived this current synthetic test encounter check.",
                  })
                }
              >
                Record synthetic encounter waiver
              </button>
              <details>
                <summary>
                  Review an existing authorized encounter procedure
                </summary>
                <p>
                  This records a Table GM review of external evidence. It does
                  not claim that Phase 7.0D ran an encounter check.
                </p>
                <label>
                  Existing unlinked procedure roll
                  <select
                    value={reviewRoll}
                    onChange={(e) => setReviewRoll(e.target.value)}
                  >
                    <option value="">
                      Choose the saved procedure evidence
                    </option>
                    {view.rolls?.savedRolls
                      .filter((c) => !c.phase7?.requestId && c.metadata.utility)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.metadata.utility?.kind === "Custom"
                            ? c.metadata.utility.expression +
                              " = " +
                              c.metadata.utility.total
                            : c.result.skill}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Authorized procedure and reviewed no-encounter evidence
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <button
                  className="quiet-button"
                  disabled={
                    busy ||
                    !reviewRoll ||
                    reason.length < 12 ||
                    !q.encounterSourceId
                  }
                  onClick={() =>
                    void command("encounter", {
                      disposition: "reviewed-no-encounter",
                      reason,
                      rollId: reviewRoll,
                      sourceId: q.encounterSourceId,
                    })
                  }
                >
                  Record reviewed no-encounter outcome
                </button>
              </details>
              <button
                className="quiet-button"
                disabled={busy}
                onClick={() =>
                  void command("encounter", {
                    disposition: "pending-encounter",
                    reason:
                      "Actual Table GM established that an encounter requires its supported scene workflow.",
                  })
                }
              >
                Hold for an actual encounter
              </button>
            </details>
          )}
          {view.isTableGM && b.kind === "narrative" && (
            <>
              <label>
                Persistent animal scene disposition
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <button
                className="quiet-button"
                disabled={reason.length < 12 || busy}
                onClick={() =>
                  void command("narrative", { checkpointId: b.key, reason })
                }
              >
                Record this narrative checkpoint
              </button>
            </>
          )}
          {view.isTableGM && b.kind === "gear" && (
            <>
              <label>
                Actual equipment
                <select
                  value={gear[b.key] ?? ""}
                  onChange={(e) =>
                    setGear({ ...gear, [b.key]: e.target.value })
                  }
                >
                  <option value="">Select recorded equipment</option>
                  {b.items?.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="quiet-button"
                disabled={busy || (!!b.items?.length && !gear[b.key])}
                onClick={() =>
                  void command("gear", {
                    checkpointId: b.key,
                    itemId: gear[b.key] ?? null,
                    found: false,
                  })
                }
              >
                {b.items?.length
                  ? "Apply the printed equipment outcome"
                  : "Confirm selected character has no eligible gear"}
              </button>
            </>
          )}
          {view.isTableGM && b.kind === "warmth" && (
            <>
              <label>
                Established warmth / shelter evidence
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <button
                className="quiet-button"
                disabled={reason.length < 12 || busy}
                onClick={() =>
                  void command("warmth", {
                    characterId: b.key.slice(5),
                    reason,
                  })
                }
              >
                Confirm actual warmth
              </button>
            </>
          )}
          {view.isTableGM && b.kind === "daily-needs" && (
            <details>
              <summary>Daily Food and Water</summary>
              <p>
                Use recorded resource dice, allocate actual fresh food units, or
                explicitly record an unmet need. Poisonous provisions require
                their own procedure.
              </p>
              {view.party.map((ch) => (
                <div key={ch.id}>
                  <b>{ch.name}</b>
                  <label>
                    Food
                    <select
                      aria-label={ch.name + " daily Food"}
                      value={food[ch.id] ?? "resource"}
                      onChange={(e) =>
                        setFood({ ...food, [ch.id]: e.target.value })
                      }
                    >
                      <option value="resource">Use Food resource die</option>
                      <option value="unmet">Record unmet Food need</option>
                      {view.provisions?.map((p) => (
                        <option key={p.itemId} value={p.itemId}>
                          {p.kind} — {p.date} {p.quarter}
                          {p.hazard ? " — requires hazard procedure" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Water
                    <select
                      aria-label={ch.name + " daily Water"}
                      value={water[ch.id] ?? "resource"}
                      onChange={(e) =>
                        setWater({ ...water, [ch.id]: e.target.value })
                      }
                    >
                      <option value="resource">Use Water resource die</option>
                      <option value="unmet">Record unmet Water need</option>
                    </select>
                  </label>
                </div>
              ))}
              <button
                className="quiet-button"
                disabled={busy}
                onClick={() =>
                  void command("daily-needs", {
                    allocations: Object.entries(food)
                      .filter(([, v]) => v !== "resource" && v !== "unmet")
                      .map(([characterId, itemId]) => ({
                        characterId,
                        itemId,
                      })),
                    unmet: [
                      ...Object.entries(food)
                        .filter(([, v]) => v === "unmet")
                        .map(([characterId]) => ({
                          characterId,
                          resource: "food",
                        })),
                      ...Object.entries(water)
                        .filter(([, v]) => v === "unmet")
                        .map(([characterId]) => ({
                          characterId,
                          resource: "water",
                        })),
                    ],
                  })
                }
              >
                Review daily needs and queue resource dice
              </button>
            </details>
          )}
        </div>
      ))}
      {view.isTableGM && (
        <>
          <label>
            <input
              type="checkbox"
              checked={q.autoComplete}
              disabled={busy}
              onChange={(e) =>
                void command("automatic", { enabled: e.target.checked })
              }
            />{" "}
            Complete routine Quarter-Days automatically once resolved.
          </label>
          {view.activity && q.adopted && !q.autoComplete && (
            <button
              className="quiet-button"
              disabled={!q.ready || busy}
              onClick={() =>
                view.dailyChronicle && view.clock.quarter === "Night"
                  ? setReviewChronicle(true)
                  : void command("complete")
              }
            >
              Complete Quarter-Day
            </button>
          )}
        </>
      )}
      {reviewChronicle && (
        <DailyChronicle
          view={view}
          requested
          onChanged={onChanged}
          onContinue={() => {
            setReviewChronicle(false);
            void command("complete");
          }}
        />
      )}
      <p>
        {q.autoComplete
          ? "Automatic completion still waits for all player choices, daily needs and encounter dispositions."
          : "The actual Table GM may complete the ready quarter here or through conversation."}
      </p>
    </section>
  );
}
