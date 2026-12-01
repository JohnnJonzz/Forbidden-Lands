"use client";
import { useEffect, useState, useRef } from "react";
import type { gameplayView } from "@/server/gameplay/service";
import type { knowledgeView } from "@/server/gameplay/knowledge";
import { memoryCategories } from "@/lib/memory-taxonomy";
import type { Memory, MemoryContent } from "@/lib/ai/schema";
import { knowledgeKinds } from "@/lib/campaign-knowledge";
import type { JournalEntry } from "@/lib/types";
const freshMemory: MemoryContent = {
  title: "",
  summary: "",
  category: "Discovery",
  knowledgeKind: "fact",
  visibility: "Party Known",
  importance: 3,
  storyState: "active",
  characterIds: [],
  npcIds: [],
  hexIds: [],
  faction: "",
  quest: "",
};
function content(m: Memory): MemoryContent {
  return {
    title: m.title,
    summary: m.summary,
    category: m.category,
    knowledgeKind:
      m.knowledgeKind ??
      (m.category === "Rumor"
        ? "rumor"
        : /suspects|believes/i.test(m.summary)
          ? "belief"
          : /claims|alleges|says/i.test(m.summary)
            ? "claim"
            : "fact"),
    visibility: m.visibility,
    importance: m.importance,
    storyState: m.storyState,
    characterIds: m.characterIds,
    npcIds: m.npcIds,
    hexIds: m.hexIds,
    faction: m.faction,
    quest: m.quest,
  };
}
export function CampaignKnowledge({
  view,
  onChanged,
  onOpenSource,
}: {
  view: ReturnType<typeof gameplayView>;
  onChanged: () => void;
  onOpenSource: (id: string) => void;
}) {
  const [data, setData] = useState<ReturnType<typeof knowledgeView>>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [reason, setReason] = useState(""),
    [memory, setMemory] = useState<MemoryContent>(freshMemory),
    [selected, setSelected] = useState<Memory | null>(null),
    [entry, setEntry] = useState<JournalEntry | null>(null),
    [title, setTitle] = useState(""),
    [text, setText] = useState(""),
    [visibility, setVisibility] = useState<"Party Known" | "GM Only">(
      "Party Known",
    );
  async function refresh() {
    try {
      const r = await fetch(
        "/api/gameplay/knowledge?" +
          new URLSearchParams({
            campaignId: view.campaignId,
            actorId: view.actorId,
          }),
        { cache: "no-store" },
      );
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setData(d);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void refresh();
  }, [view.campaignRevision, view.run?.id]);
  const retry = useRef<{ key: string; body: object } | null>(null);
  async function act(command: object) {
    setBusy(true);
    setError("");
    const key = JSON.stringify({ command, run: view.run!.id });
    if (retry.current?.key !== key)
      retry.current = {
        key,
        body: {
          campaignId: view.campaignId,
          actorId: view.actorId,
          runId: view.run!.id,
          operationId: crypto.randomUUID(),
          ...command,
        },
      };
    try {
      const r = await fetch("/api/gameplay/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(retry.current!.body),
      });
      const d = await r.json();
      if (!r.ok) {
        retry.current = null;
        throw Error(d.error);
      }
      retry.current = null;
      await refresh();
      onChanged();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return <p role="status">{error || "Loading campaign knowledge…"}</p>;
  const groups = new Map<string, JournalEntry[]>();
  for (const j of data.journal.filter(
    (j) => !data.operationJournalIds.includes(j.id),
  )) {
    const key = j.knowledge?.date ?? "Earlier history";
    groups.set(key, [...(groups.get(key) ?? []), j]);
  }
  return (
    <section aria-label="Campaign Journal and memory">
      <h2>Journal & campaign memory</h2>
      {error && <p role="alert">{error}</p>}
      {data.isTableGM &&
        data.captureWarnings.map((w) => (
          <p role="status" key={w.requestId}>
            Optional memory capture {w.status} for response {w.requestId}. The
            narration is retained; review its source conversation if needed.
          </p>
        ))}
      <p>
        Significant accounts are recorded quietly. Unreviewed accounts, claims
        and beliefs remain distinct from established canon.
      </p>
      <details>
        <summary>Current situation</summary>
        <p>{data.situation?.scene}</p>
        <p>
          {data.situation?.location} · {data.situation?.authoritative.date} ·{" "}
          {data.situation?.authoritative.quarter}
        </p>
        <p>{data.situation?.objective}</p>
      </details>
      {[...groups].map(([date, entries]) => (
        <section key={date}>
          <h3>{date}</h3>
          {entries.map((j) => (
            <article key={j.id} id={"journal-" + j.id}>
              <h4>{j.title}</h4>
              {j.knowledge && (
                <small>
                  {j.knowledge.chronicle === "daily"
                    ? "Daily Chronicle · "
                    : ""}
                  {j.knowledge.quarter} · {j.knowledge.location} (
                  {j.knowledge.hex}) · {j.knowledge.visibility} ·{" "}
                  {j.knowledge.review}
                  {j.knowledge.origin === "AI-generated"
                    ? " · AI-generated account"
                    : ""}
                </small>
              )}
              {j.knowledge?.chronicle && (
                <small>
                  Content origin:{" "}
                  {j.knowledge.chronicleSource?.origin ??
                    "manual/legacy — automatic generation unverified"}
                  {j.knowledge.chronicleSource?.edited ? " · GM edited" : ""}
                </small>
              )}
              {j.knowledge?.origin === "Table GM" && !j.knowledge.chronicle && (
                <small>GM-authored Journal entry (manual)</small>
              )}
              <p>{j.text}</p>
              {!!j.knowledge?.characterIds.length && (
                <p>
                  Characters:{" "}
                  {j.knowledge.characterIds
                    .map(
                      (id) => view.party.find((c) => c.id === id)?.name ?? id,
                    )
                    .join(", ")}
                </p>
              )}
              {!!j.knowledge?.discoveries.length && (
                <p>Discoveries: {j.knowledge.discoveries.join("; ")}</p>
              )}
              {!!j.knowledge?.decisions.length && (
                <p>Decisions: {j.knowledge.decisions.join("; ")}</p>
              )}
              {!!j.knowledge?.objectives.length && (
                <p>Objectives: {j.knowledge.objectives.join("; ")}</p>
              )}
              {j.knowledge?.npcIds.length ? (
                <p>NPCs: {j.knowledge.npcIds.join(", ")}</p>
              ) : null}
              {j.knowledge?.memoryIds.length ? (
                <p>
                  Related memories:{" "}
                  {j.knowledge.memoryIds
                    .map((mid) => data.memories.find((m) => m.id === mid))
                    .filter(Boolean)
                    .map((m) => m!.title)
                    .join(", ") || "Awaiting canon review"}
                </p>
              ) : null}
              {j.knowledge?.sourceMessageIds.map((id) => (
                <button
                  key={id}
                  className="quiet-button"
                  onClick={() => onOpenSource(id)}
                >
                  Source conversation
                </button>
              ))}
              {data.isTableGM && (
                <button
                  className="quiet-button"
                  onClick={() => {
                    setEntry(j);
                    setTitle(j.title);
                    setText(j.text);
                    setVisibility(j.knowledge?.visibility ?? "Party Known");
                  }}
                >
                  Edit Journal entry
                </button>
              )}
              {data.isTableGM && j.knowledge?.review === "archived" && (
                <button
                  disabled={busy || !reason}
                  onClick={() =>
                    void act({
                      operation: "journal-save",
                      id: j.id,
                      revision: j.knowledge?.revision,
                      title: j.title,
                      text: j.text,
                      visibility: j.knowledge!.visibility,
                      action: "restore",
                      reason,
                    })
                  }
                >
                  Restore entry
                </button>
              )}
            </article>
          ))}
        </section>
      ))}
      {!!data.operationJournalIds.length && (
        <details>
          <summary>Quarter-Day receipts and earlier mechanical history</summary>
          {data.journal
            .filter((j) => data.operationJournalIds.includes(j.id))
            .map((j) => (
              <article key={j.id}>
                <h4>{j.title}</h4>
                <p>{j.text}</p>
              </article>
            ))}
        </details>
      )}
      <h3>Campaign canon</h3>
      {data.memories
        .filter((m) => ["approved", "corrected"].includes(m.status))
        .map((m) => (
          <article key={m.id}>
            <h4>{m.title}</h4>
            <small>
              {m.knowledgeKind ??
                (m.category === "Rumor" ? "rumor" : "unclassified")}{" "}
              · {m.status} · {m.visibility}
            </small>
            <p>{m.summary}</p>
            {m.source?.kind === "chat" && (
              <button onClick={() => onOpenSource(m.source!.id)}>
                Source conversation
              </button>
            )}
            {data.isTableGM && (
              <button
                onClick={() => {
                  setSelected(m);
                  setMemory(content(m));
                }}
              >
                Correct memory
              </button>
            )}
          </article>
        ))}
      {data.isTableGM && (
        <>
          <details>
            <summary>
              Quiet memory review (
              {data.memories.filter((m) => m.status === "proposed").length})
            </summary>
            <p>
              Review when convenient; this does not block play. Approval
              establishes only the recorded classification, not the truth of an
              NPC claim.
            </p>
            {data.memories
              .filter((m) => m.status === "proposed")
              .map((m) => (
                <article key={m.id}>
                  <h4>{m.title}</h4>
                  <small>
                    {m.knowledgeKind ?? "unclassified"} · {m.visibility} ·
                    proposed
                  </small>
                  <p>{m.summary}</p>
                  <p>Source: {m.provenance?.excerpt}</p>
                  <button
                    onClick={() => {
                      setSelected(m);
                      setMemory(content(m));
                    }}
                  >
                    Edit proposal
                  </button>
                  {["approve", "reject"].map((action) => (
                    <button
                      key={action}
                      disabled={busy || !reason.trim()}
                      onClick={() =>
                        void act({
                          operation: "memory-review",
                          id: m.id,
                          revision: m.revision,
                          action,
                          reason,
                        })
                      }
                    >
                      {action === "approve"
                        ? "Approve memory"
                        : "Reject memory"}
                    </button>
                  ))}
                </article>
              ))}
          </details>
          <details>
            <summary>Archived memories</summary>
            {data.memories
              .filter((m) => m.status === "archived")
              .map((m) => (
                <article key={m.id}>
                  <h4>{m.title}</h4>
                  <p>{m.summary}</p>
                  <button
                    disabled={busy || !reason.trim()}
                    onClick={() =>
                      void act({
                        operation: "memory-review",
                        id: m.id,
                        revision: m.revision,
                        action: "restore",
                        reason,
                      })
                    }
                  >
                    Restore memory
                  </button>
                </article>
              ))}
          </details>
          <label>
            Review or correction reason
            <input
              aria-label="Knowledge review reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <details open={selected ? true : undefined}>
            <summary>
              {selected ? "Correct selected memory" : "Manual memory / secret"}
            </summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void act(
                  selected
                    ? {
                        operation: "memory-review",
                        id: selected.id,
                        revision: selected.revision,
                        action: "edit",
                        reason,
                        content: memory,
                      }
                    : { operation: "memory-create", reason, content: memory },
                ).then((ok) => {
                  if (ok) {
                    setSelected(null);
                    setMemory(freshMemory);
                  }
                });
              }}
            >
              <label>
                Memory title
                <input
                  required
                  value={memory.title}
                  onChange={(e) =>
                    setMemory({ ...memory, title: e.target.value })
                  }
                />
              </label>
              <label>
                Memory summary
                <textarea
                  required
                  value={memory.summary}
                  onChange={(e) =>
                    setMemory({ ...memory, summary: e.target.value })
                  }
                />
              </label>
              <label>
                Information type
                <select
                  aria-label="Information type"
                  value={memory.knowledgeKind ?? "fact"}
                  onChange={(e) =>
                    setMemory({
                      ...memory,
                      knowledgeKind: e.target
                        .value as MemoryContent["knowledgeKind"],
                      ...(e.target.value === "secret"
                        ? { visibility: "GM Only" as const }
                        : {}),
                    })
                  }
                >
                  {knowledgeKinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Category
                <select
                  aria-label="Category"
                  value={memory.category}
                  onChange={(e) =>
                    setMemory({
                      ...memory,
                      category: e.target.value as MemoryContent["category"],
                    })
                  }
                >
                  {memoryCategories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Memory visibility
                <select
                  aria-label="Memory visibility"
                  value={memory.visibility}
                  onChange={(e) =>
                    setMemory({
                      ...memory,
                      visibility: e.target.value as MemoryContent["visibility"],
                    })
                  }
                >
                  <option>Party Known</option>
                  <option>GM Only</option>
                  {memory.visibility === "Character Specific" && (
                    <option>Character Specific</option>
                  )}
                </select>
              </label>
              <button disabled={busy || !reason.trim()}>Save memory</button>
              {selected && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void act({
                        operation: "memory-review",
                        id: selected.id,
                        revision: selected.revision,
                        action: selected.locked ? "lock" : "lock",
                        locked: !selected.locked,
                        reason,
                      })
                    }
                    disabled={busy || !reason.trim()}
                  >
                    {selected.locked ? "Unlock memory" : "Lock memory"}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !reason.trim()}
                    onClick={() =>
                      void act({
                        operation: "memory-review",
                        id: selected.id,
                        revision: selected.revision,
                        action: "archive",
                        reason,
                      })
                    }
                  >
                    Archive memory
                  </button>
                  <button type="button" onClick={() => setSelected(null)}>
                    Cancel memory edit
                  </button>
                </>
              )}
            </form>
          </details>
          <details open={entry ? true : undefined}>
            <summary>
              {entry ? "Edit selected Journal entry" : "Manual Journal entry"}
            </summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void act({
                  operation: "journal-save",
                  ...(entry
                    ? { id: entry.id, revision: entry.knowledge?.revision ?? 1 }
                    : {}),
                  title,
                  text,
                  visibility,
                  action: "save",
                  reason,
                }).then((ok) => {
                  if (ok) {
                    setEntry(null);
                    setTitle("");
                    setText("");
                  }
                });
              }}
            >
              <label>
                Journal title
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label>
                Journal text
                <textarea
                  required
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              <label>
                Journal visibility
                <select
                  aria-label="Journal visibility"
                  value={visibility}
                  onChange={(e) =>
                    setVisibility(e.target.value as typeof visibility)
                  }
                >
                  <option>Party Known</option>
                  <option>GM Only</option>
                </select>
              </label>
              <button disabled={busy || !reason.trim()}>
                Save Journal entry
              </button>
              {entry && (
                <button
                  type="button"
                  disabled={busy || !reason.trim()}
                  onClick={() =>
                    void act({
                      operation: "journal-save",
                      id: entry.id,
                      revision: entry.knowledge?.revision ?? 1,
                      title,
                      text,
                      visibility,
                      action: "archive",
                      reason,
                    })
                  }
                >
                  Archive Journal entry
                </button>
              )}
            </form>
          </details>
          <details>
            <summary>Correction history</summary>
            {data.audit
              .filter((a) => a.before_json)
              .map((a) => (
                <p key={String(a.id)}>
                  {String(a.kind)} · {String(a.reason)}{" "}
                  <button
                    disabled={
                      busy ||
                      !reason.trim() ||
                      !data.journal.some((j) => j.id === a.entry_id)
                    }
                    onClick={() => {
                      const j = data.journal.find((j) => j.id === a.entry_id)!;
                      void act({
                        operation: "journal-restore",
                        id: j.id,
                        revision: j.knowledge?.revision ?? 1,
                        auditId: a.id,
                        reason,
                      });
                    }}
                  >
                    Restore previous Journal version
                  </button>
                </p>
              ))}
            {data.memoryHistory.map((m) => (
              <details key={m.id}>
                <summary>Memory {m.id}</summary>
                {m.history.map((h, i) => (
                  <p key={i}>
                    {String(h.createdAt)} · {String(h.reason)} ·{" "}
                    {h.snapshot.summary}
                  </p>
                ))}
              </details>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
