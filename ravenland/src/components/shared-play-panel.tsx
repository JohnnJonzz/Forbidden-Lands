"use client";
import { useEffect, useState, useRef } from "react";
import type { gameplayView } from "@/server/gameplay/service";
import type { sharedView } from "@/server/gameplay/shared-play";
export function SharedPlayPanel({
  view,
  onChanged,
}: {
  view: ReturnType<typeof gameplayView>;
  onChanged: () => void;
}) {
  const [historyLimit, setHistoryLimit] = useState(40);
  const [confirmedEffect, setConfirmedEffect] = useState(false),
    [confirmedResource, setConfirmedResource] = useState<"food" | "water">(
      "food",
    );
  const [disconnected, setDisconnected] = useState(false);
  const [state, setState] = useState<ReturnType<typeof sharedView>>(null),
    [selected, setSelected] = useState<string[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [reason, setReason] = useState(""),
    [unmet, setUnmet] = useState(false),
    [item, setItem] = useState(""),
    [recipient, setRecipient] = useState("");
  const pending = useRef<{ key: string; body: unknown } | null>(null);
  async function refresh() {
    try {
      const r = await fetch(
        "/api/gameplay/shared?" +
          new URLSearchParams({
            campaignId: view.campaignId,
            actorId: view.actorId,
          }),
        { cache: "no-store" },
      );
      if (r.ok) {
        setState(await r.json());
        setDisconnected(false);
      } else setDisconnected(true);
    } catch {
      setDisconnected(true);
    }
  }
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 1800);
    return () => clearInterval(timer);
  }, [view.campaignId, view.run?.id]);
  async function act(operation: string, extra: object = {}) {
    setBusy(true);
    setError("");
    const key = JSON.stringify({ operation, extra, run: view.run!.id });
    if (pending.current?.key !== key)
      pending.current = {
        key,
        body: {
          campaignId: view.campaignId,
          actorId: view.actorId,
          runId: view.run!.id,
          operationId: crypto.randomUUID(),
          operation,
          ...extra,
        },
      };
    try {
      const r = await fetch("/api/gameplay/shared", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pending.current.body),
        }),
        v = await r.json();
      if (!r.ok) {
        pending.current = null;
        throw Error(v.error);
      }
      pending.current = null;
      if (v.providerError) setError(v.providerError.message);
      setSelected([]);
      await refresh();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function complete() {
    setBusy(true);
    setError("");
    try {
      const fresh = await (
        await fetch(
          "/api/gameplay?" +
            new URLSearchParams({
              campaignId: view.campaignId,
              actorId: view.actorId,
            }),
        )
      ).json();
      if (
        fresh.run?.id !== view.run?.id ||
        fresh.activity?.id !== view.activity?.id
      )
        throw Error("The activity changed. Refresh before completing.");
      const r = await fetch("/api/gameplay/quarter", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            campaignId: view.campaignId,
            actorId: view.actorId,
            runId: view.run!.id,
            activityId: view.activity?.id ?? null,
            revision: fresh.campaignRevision,
            operationId: crypto.randomUUID(),
            operation: "complete",
          }),
        }),
        v = await r.json();
      if (!r.ok) throw Error(v.error);
      onChanged();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function recordWarmth(characterId: string) {
    setBusy(true);
    setError("");
    try {
      const fresh = await fetch(
          "/api/gameplay?" +
            new URLSearchParams({
              campaignId: view.campaignId,
              actorId: view.actorId,
            }),
          { cache: "no-store" },
        ),
        v = await fresh.json();
      if (!fresh.ok) throw Error(v.error);
      const r = await fetch("/api/gameplay/quarter", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            campaignId: view.campaignId,
            actorId: view.actorId,
            runId: v.run.id,
            activityId: v.activity?.id ?? null,
            revision: v.campaignRevision,
            operationId: crypto.randomUUID(),
            operation: "warmth",
            characterId,
            reason,
          }),
        }),
        out = await r.json();
      if (!r.ok) throw Error(out.error);
      onChanged();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Shared dice history">
      <h3>Shared dice history</h3>
      {view.isTableGM &&
        view.completion?.blockers.some((b) => b.kind === "warmth") && (
          <details open>
            <summary>Actual warmth required</summary>
            <p>
              Cold recovery needs real warmth, confirmed by the Table GM.
              Narration or accepting other results does not provide it.
            </p>
            <input
              aria-label="Actual warmth reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            {view.completion.blockers
              .filter((b) => b.kind === "warmth")
              .map((b) => (
                <button
                  key={b.key}
                  className="quiet-button"
                  disabled={busy || reason.trim().length < 12}
                  onClick={() => void recordWarmth(b.key.replace(/^warm:/, ""))}
                >
                  Record actual warmth:{" "}
                  {view.party.find((p) => p.id === b.key.replace(/^warm:/, ""))
                    ?.name ?? b.key}
                </button>
              ))}
          </details>
        )}

      {state &&
        (state.needsDue || state.resourceStatus.some((x) => x.satisfied)) && (
          <p aria-label="Daily Food and Water status">
            Food and Water:{" "}
            {state.resourceStatus.filter((x) => x.satisfied).length} of{" "}
            {state.resourceStatus.length} satisfied.
            {state.resourceStatus.some((x) => !x.satisfied)
              ? " Still needed: " +
                state.resourceStatus
                  .filter((x) => !x.satisfied)
                  .map((x) => x.name + " " + x.resource)
                  .join(", ")
              : ""}
          </p>
        )}
      {state &&
        !state.needsDue &&
        !state.resourceStatus.some((x) => x.satisfied) && (
          <p aria-label="Daily Food and Water status">
            The daily Food/Water checkpoint is not due. Previous consumption
            remains in saved history.
          </p>
        )}
      {view.isTableGM && (
        <button
          className="quiet-button"
          disabled={busy}
          onClick={() =>
            void act("reconcile-resources", {
              reason:
                "Review existing committed Food and Water receipts without replaying any dice or resource effects.",
            })
          }
        >
          Reconcile saved Food and Water receipts
        </button>
      )}
      {view.isTableGM && (
        <details>
          <summary>Review an ambiguous saved resource result</summary>
          <p>
            Select one result in saved history. This confirms an existing
            effect; it never rolls again or changes a resource die. The server
            requires matching character, current in-world day, die, result and
            current resource value.
          </p>
          <label>
            Resource{" "}
            <select
              value={confirmedResource}
              onChange={(e) =>
                setConfirmedResource(e.target.value as "food" | "water")
              }
            >
              <option value="food">Food</option>
              <option value="water">Water</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={confirmedEffect}
              onChange={(e) => setConfirmedEffect(e.target.checked)}
            />
            I confirm this was the selected resource consumption and its
            required effect was already applied.
          </label>
          <input
            aria-label="Existing resource confirmation reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <button
            disabled={
              busy ||
              selected.length !== 1 ||
              !confirmedEffect ||
              reason.trim().length < 12
            }
            onClick={() =>
              void act("confirm-resource-receipt", {
                rollIds: selected,
                resource: confirmedResource,
                effectAlreadyApplied: true,
                reason,
              })
            }
          >
            Confirm existing resource receipt
          </button>
        </details>
      )}

      {disconnected && (
        <p role="status">
          Connection interrupted. Reconnecting to the saved campaign…
        </p>
      )}
      {view.gmFoundation &&
        !!view.gmTurns?.some((t) =>
          ["queued", "processing"].includes(String(t.status)),
        ) && (
          <p role="status">
            The shared GM is responding. Saved messages and dice are queued in
            order.
          </p>
        )}
      {view.gmFoundation &&
        ["failed", "interrupted"].includes(
          String(view.gmTurns?.at(-1)?.status),
        ) && (
          <p role="status">
            The last GM response was interrupted. Your saved messages and dice
            remain available.
          </p>
        )}
      <p>
        Roll normally on your character sheets. Requested rolls collect
        together; you can also select saved results to send to the GM.
      </p>
      {state?.needsDue && !!state.due.length && (
        <p role="status">
          It is time to consume supplies:{" "}
          {state.due.map((n) => n.name + " — " + n.resource).join("; ")}. Roll
          Food and Water directly on the sheets, or share an actual provision.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        className="quiet-button"
        disabled={busy || !selected.length}
        onClick={() => void act("batch", { rollIds: selected })}
      >
        Send selected rolls to GM
      </button>
      <details>
        <summary>Recent campaign rolls</summary>
        {state?.history
          .slice(-historyLimit)
          .reverse()
          .map((d) => (
            <article key={d.id}>
              <label>
                <input
                  aria-label={"Select saved roll " + d.id}
                  type="checkbox"
                  checked={selected.includes(d.id)}
                  onChange={(e) =>
                    setSelected((s) =>
                      e.target.checked
                        ? [...s, d.id]
                        : s.filter((x) => x !== d.id),
                    )
                  }
                />
                {d.name} — {d.label ?? d.skill}:{" "}
                {d.utility?.kind === "Custom"
                  ? d.utility.total
                  : d.result.successes + " successes"}
                {d.result.pushed ? " · pushed once" : ""}
                {d.resourceEffect
                  ? " · resource effect applied · daily need satisfied"
                  : ""}
                {state.batches.some((b) => b.rollIds.includes(d.id))
                  ? " · GM submission: " +
                    state.batches.find((b) => b.rollIds.includes(d.id))!.status
                  : " · saved; sharing with GM optional"}
              </label>
              <small>
                {d.createdAt} · {d.clock?.date ?? "Preserved historical roll"}{" "}
                {d.clock?.quarter ?? ""} ·{" "}
                {d.utility?.kind === "Custom"
                  ? d.utility.expression + ": " + d.utility.faces.join(", ")
                  : [
                      ...d.original.attribute,
                      ...d.original.skillDice,
                      ...d.original.gear,
                      ...d.original.artifacts.map((x) => x.value),
                    ].join(", ")}
                {d.result.pushed
                  ? " → " +
                    [
                      ...d.result.attribute,
                      ...d.result.skillDice,
                      ...d.result.gear,
                    ].join(", ") +
                    " · attribute damage " +
                    d.result.attributeDamage +
                    " · gear damage " +
                    d.result.gearDamage +
                    " · WP " +
                    d.result.willpower
                  : ""}
              </small>
              {d.pushAllowed && d.result.successes === 0 && (
                <button
                  onClick={async () => {
                    const r = await fetch("/api/gameplay/rolls", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        campaignId: view.campaignId,
                        activityId: view.activity?.id ?? view.run!.id,
                        actorId: d.characterId,
                        operationId: crypto.randomUUID(),
                        runId: view.run!.id,
                        requestId: d.requestId ?? null,
                        revision:
                          view.rolls?.requests.find((q) => q.id === d.requestId)
                            ?.revision ?? null,
                        operation: "keep",
                        rollId: d.id,
                      }),
                    });
                    if (!r.ok) setError((await r.json()).error);
                    await refresh();
                    onChanged();
                  }}
                >
                  Keep saved result
                </button>
              )}
            </article>
          ))}
      </details>
      {!!state && state.history.length > historyLimit && (
        <button onClick={() => setHistoryLimit((n) => n + 40)}>
          Show older rolls
        </button>
      )}
      {!!state?.batches.length && (
        <small>
          {state.batches.length} consolidated GM exchanges saved in the
          conversation.
        </small>
      )}
      {view.isTableGM && (
        <>
          <button
            className="gold-button"
            disabled={busy || !view.activity}
            onClick={() => void complete()}
          >
            Complete Quarter-Day
          </button>
          <details>
            <summary>Table GM adjudication</summary>
            <p>
              Accept an unsupported or exceptional activity outcome as your
              ruling. This does not invent an official success, spend WP, choose
              Push, or consume supplies.
            </p>
            <label>
              Ruling
              <input
                aria-label="Table GM ruling"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={unmet}
                onChange={(e) => setUnmet(e.target.checked)}
              />
              Explicitly record any remaining daily needs as unmet
            </label>
            <button
              disabled={busy || reason.trim().length < 8}
              onClick={() => void act("adjudicate", { reason, unmet })}
            >
              Accept narrative resolution
            </button>
          </details>
          {!!state?.provisions.length && (
            <details>
              <summary>Share provisions</summary>
              <label>
                Actual provision
                <select
                  aria-label="Actual provision"
                  value={item}
                  onChange={(e) => setItem(e.target.value)}
                >
                  <option value="">Choose a provision</option>
                  {state.provisions.map((p) => (
                    <option key={p.itemId} value={p.itemId}>
                      {p.kind} ·{" "}
                      {state.party.find((c) => c.id === p.ownerId)?.name} ·{" "}
                      {p.date}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Recipient
                <select
                  aria-label="Provision recipient"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                >
                  <option value="">Choose recipient</option>
                  {state.party.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={busy || !item || !recipient}
                onClick={() =>
                  void act("share", {
                    itemId: item,
                    characterId: recipient,
                    resource:
                      state.provisions.find((p) => p.itemId === item)?.kind ===
                      "Water"
                        ? "water"
                        : "food",
                    reason:
                      "Table GM confirms the declared sharing of this actual provision.",
                  })
                }
              >
                Use this provision
              </button>
            </details>
          )}
          <label>
            <input
              aria-label="Automatic routine completion"
              type="checkbox"
              checked={view.completion?.autoComplete ?? false}
              onChange={async (e) => {
                const r = await fetch("/api/gameplay/quarter", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    campaignId: view.campaignId,
                    actorId: view.actorId,
                    runId: view.run!.id,
                    activityId: view.activity?.id ?? null,
                    revision: view.campaignRevision,
                    operationId: crypto.randomUUID(),
                    operation: "automatic",
                    enabled: e.target.checked,
                  }),
                });
                if (!r.ok) setError((await r.json()).error);
                onChanged();
              }}
            />
            Complete routine quarters automatically when resolved
          </label>
        </>
      )}
      {view.rolls?.requests
        .filter((q) => q.status === "awaiting_talent_decision")
        .map((q) => (
          <p key={q.id}>
            {view.party.find((p) => p.id === q.characterId)?.name}: use Path of
            the Forest for 1 WP?{" "}
            {["talent", "decline"].map((operation) => (
              <button
                key={operation}
                onClick={async () => {
                  const r = await fetch("/api/gameplay/rolls", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      campaignId: view.campaignId,
                      actorId: q.characterId,
                      activityId: q.activityId,
                      runId: view.run!.id,
                      operationId: crypto.randomUUID(),
                      requestId: q.id,
                      revision: q.revision,
                      operation,
                    }),
                  });
                  if (!r.ok) setError((await r.json()).error);
                  await refresh();
                  onChanged();
                }}
              >
                {operation === "talent" ? "Spend 1 WP" : "Decline"}
              </button>
            ))}
          </p>
        ))}
      <details>
        <summary>Advanced · procedures and diagnostics</summary>
        {view.completion?.blockers.map((b) => (
          <p key={b.key}>{b.description}</p>
        ))}
        {view.isTableGM && state?.providerConfiguration && (
          <section aria-label="AI GM provider diagnostics">
            <h4>AI GM provider</h4>
            <p>
              Mode: {state.providerConfiguration.mode}. Model:{" "}
              {state.providerConfiguration.model}. Server API key:{" "}
              {state.providerConfiguration.configured
                ? "present (validated only by a successful request)"
                : "missing"}
              .
            </p>
            <p>
              Request diagnostics contain no API keys, source passages or player
              message bodies.
            </p>
            {state.providerDiagnostics.map((row) => (
              <p key={String(row.id)}>
                Request {String(row.id)} ·{" "}
                {String(row.diagnostics?.provider ?? "legacy")} ·{" "}
                {String(row.diagnostics?.status ?? "legacy / unverified")} ·
                model {String(row.diagnostics?.model ?? "unknown")} · context{" "}
                {String(row.diagnostics?.contextBytes ?? "unknown")} bytes ·
                fallback reason{" "}
                {String(
                  row.diagnostics
                    ? (row.diagnostics.fallbackReason ?? "none")
                    : "not recorded",
                )}{" "}
                · provider request{" "}
                {String(row.diagnostics?.providerRequestId ?? "not available")}
              </p>
            ))}
          </section>
        )}
        <pre>{JSON.stringify(view.rolls?.packet, null, 2)}</pre>
      </details>
    </section>
  );
}
