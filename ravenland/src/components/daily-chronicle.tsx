"use client";
import { useEffect, useRef, useState } from "react";
import type { gameplayView } from "@/server/gameplay/service";
import type { chronicleView } from "@/server/gameplay/chronicle";
export function DailyChronicle({
  view,
  requested = false,
  onContinue,
  onChanged,
}: {
  view: ReturnType<typeof gameplayView>;
  requested?: boolean;
  onContinue?: () => void;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(requested),
    [date, setDate] = useState(view.clock.date),
    [data, setData] = useState<ReturnType<typeof chronicleView> | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [title, setTitle] = useState(""),
    [text, setText] = useState("");
  const dirty = useRef(false);
  const readSequence = useRef(0);
  const retry = useRef<{ key: string; body: object } | null>(null);
  useEffect(() => {
    if (requested) setOpen(true);
  }, [requested]);
  async function refresh() {
    const sequence = ++readSequence.current;
    const r = await fetch(
        "/api/gameplay/chronicle?" +
          new URLSearchParams({
            campaignId: view.campaignId,
            actorId: view.actorId,
            date,
          }),
        { cache: "no-store" },
      ),
      d = await r.json();
    if (!r.ok) throw Error(d.error);
    if (sequence !== readSequence.current) return;
    setData(d);
    if (!dirty.current) {
      const shown =
        d.state.candidate ??
        (d.saved &&
        (d.saved.knowledge?.revision ?? 1) !== (d.state.journalRevision ?? 1)
          ? d.saved
          : (d.state.draft ?? d.saved));
      setTitle(shown?.title ?? "A Day in the Ravenlands");
      setText(shown?.text ?? "");
    }
  }
  useEffect(() => {
    if (open) void refresh().catch((e) => setError(e.message));
  }, [open, date, view.campaignRevision]);
  useEffect(() => {
    if (!open || !data?.generating) return;
    const timer = setInterval(
      () => void refresh().catch((e) => setError(e.message)),
      2000,
    );
    return () => clearInterval(timer);
  }, [open, data?.generating, date]);
  if (!view.dailyChronicle || !view.isTableGM) return null;
  async function act(operation: string, extra: object = {}) {
    if (!data) return;
    setBusy(true);
    setError("");
    const key = JSON.stringify({
      operation,
      extra,
      date,
      revision: data.state.revision,
    });
    if (retry.current?.key !== key)
      retry.current = {
        key,
        body: {
          campaignId: view.campaignId,
          actorId: view.actorId,
          runId: view.run!.id,
          operationId: crypto.randomUUID(),
          date: data.date,
          revision: data.state.revision,
          operation,
          ...extra,
        },
      };
    try {
      const r = await fetch("/api/gameplay/chronicle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(retry.current.body),
        }),
        v = await r.json();
      if (!r.ok) {
        retry.current = null;
        throw Error(v.error);
      }
      retry.current = null;
      dirty.current = false;
      await refresh();
      if (v.error) setError(v.error);
      if (v.status === "processing") setError(v.message);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const shownSource = data?.state.candidate
    ? data.state.candidateSource
    : data?.saved &&
        (data.saved.knowledge?.revision ?? 1) !==
          (data.state.journalRevision ?? 1)
      ? data.saved.knowledge?.chronicleSource
      : data?.state.draftSource;
  const continueNow = () => {
    setOpen(false);
    onContinue?.();
  };
  return (
    <section aria-label="Daily Chronicle" className="daily-chronicle">
      {!open ? (
        <button className="quiet-button" onClick={() => setOpen(true)}>
          {view.clock.quarter === "Night"
            ? "Review Today's Chronicle"
            : "Daily Chronicle / previous days"}
        </button>
      ) : (
        <>
          <h3>Daily Chronicle</h3>
          <p>
            Optional adventure account. Saving does not complete Night or
            advance the clock.
          </p>
          <label>
            Chronicle date{" "}
            <select
              aria-label="Chronicle date"
              value={date}
              disabled={busy || data?.generating}
              onChange={(e) => {
                dirty.current = false;
                setData(null);
                setDate(e.target.value);
              }}
            >
              {[...new Set([date, ...(data?.dates ?? [])])].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          {(error || data?.generationError) && (
            <p role="alert">{error || data?.generationError}</p>
          )}
          {data && (
            <>
              <p aria-label="Chronicle content provenance">
                {shownSource?.origin === "openai"
                  ? "AI provider generated draft"
                  : shownSource?.origin === "controlled-provider"
                    ? "Controlled-provider test draft — not live AI acceptance"
                    : shownSource?.origin === "manual"
                      ? "Manually entered draft"
                      : "Manual/legacy origin not recorded — automatic generation unverified"}
                {shownSource?.edited ? " · edited after generation" : ""}
              </p>
              <p>
                {data.dateLabel} ·{" "}
                {data.state.location ||
                  (data.dateLabel === view.clock.displayDate
                    ? view.clock.location
                    : "Recorded locations")}{" "}
                · {data.state.hex}
              </p>
              <p role="status">
                {data.state.candidate
                  ? "New provider draft — not yet saved. The previous account is preserved until Save."
                  : data.saved
                    ? "Saved to Journal; the day may still be incomplete."
                    : data.state.draft
                      ? "Draft — not yet saved to Journal."
                      : "No draft generated."}
              </p>
              <button
                disabled={busy || data.generating}
                onClick={() => void act("generate")}
              >
                {data.state.draftSource?.generationId ||
                data.state.candidateSource
                  ? "Regenerate Draft"
                  : "Generate Chronicle"}
              </button>
              {data.generating && (
                <p>
                  Generating. You may continue without waiting; reopen to
                  recover the result.
                </p>
              )}
              {data.state.candidate && (
                <details open>
                  <summary>
                    Replacement draft — existing draft preserved
                  </summary>
                  <p>{data.state.candidate.text}</p>
                  <button
                    disabled={busy}
                    onClick={() => void act("accept-replacement")}
                  >
                    Use replacement draft
                  </button>
                </details>
              )}
              <label>
                Chronicle title
                <input
                  aria-label="Chronicle title"
                  value={title}
                  onChange={(e) => {
                    dirty.current = true;
                    setTitle(e.target.value);
                  }}
                />
              </label>
              <label>
                Chronicle draft
                <textarea
                  aria-label="Chronicle draft"
                  value={text}
                  onChange={(e) => {
                    dirty.current = true;
                    setText(e.target.value);
                  }}
                />
              </label>
              <button
                disabled={busy || !text.trim()}
                onClick={() =>
                  void act("edit", {
                    title,
                    text,
                    useCandidate: !!data.state.candidate,
                  })
                }
              >
                Keep Edited Draft
              </button>
              <button
                disabled={
                  busy ||
                  !(data.state.candidate ?? data.state.draft) ||
                  title !== (data.state.candidate ?? data.state.draft)?.title ||
                  text !== (data.state.candidate ?? data.state.draft)?.text
                }
                onClick={() =>
                  void act("save", { useCandidate: !!data.state.candidate })
                }
              >
                Save to Journal
              </button>
              {data.saved && (
                <p>
                  Further corrections are also available in the Journal's
                  existing editor.
                </p>
              )}
            </>
          )}
          <button className="quiet-button" onClick={continueNow}>
            {requested ? "Continue Without Chronicle" : "Skip for Now"}
          </button>
          {onContinue && requested && (
            <button className="quiet-button" onClick={continueNow}>
              Continue to Morning
            </button>
          )}
        </>
      )}
    </section>
  );
}
