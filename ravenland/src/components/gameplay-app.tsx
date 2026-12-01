"use client";
import { SimpleGameplay } from "./simple-gameplay";
import { sharedCompletionIntent } from "@/lib/shared-completion-intent";
import { DailyChronicle } from "./daily-chronicle";
import { CampaignKnowledge } from "./campaign-knowledge";
import { ImageLibraryPanel } from "./image-library-panel";
import { SharedPlayPanel } from "./shared-play-panel";
import { GameplayQuarter } from "./gameplay-quarter";
import { GameplayRolls } from "./gameplay-rolls";
import { SourcebookLibraryPanel } from "./sourcebook-library";
import { useEffect, useState, useRef } from "react";
import {
  stationaryActivities,
  phase7Capability,
  type Assignment,
} from "@/lib/gameplay";
import type { gameplayView } from "@/server/gameplay/service";
import { CampaignHeader } from "./campaign-header";
import { Sidebar } from "./sidebar";
import { HexMap } from "./hex-map";
import { GameplayTesting } from "./gameplay-testing";
import {
  Feather,
  Send,
  MessageSquare,
  Compass,
  Map as MapIcon,
  BookOpen,
  Users,
  Settings,
} from "lucide-react";
import type { CampaignRecord } from "@/lib/types";
type View = ReturnType<typeof gameplayView>;
const tools = [
  { name: "Conversation", icon: MessageSquare },
  { name: "Journey Settings", icon: Compass },
  { name: "Map", icon: MapIcon },
  { name: "Journal", icon: BookOpen },
  { name: "Characters", icon: Users },
  { name: "Rules Library", icon: BookOpen },
  { name: "Image Library", icon: BookOpen },
  { name: "Campaign Settings", icon: Settings },
];
const example =
  "Edrus makes camp, Grogahx forages, Rose keeps watch, and Elyanna rests.";
export function GameplayApp({ campaignId }: { campaignId: string }) {
  const [view, setView] = useState<View | null>(null),
    [record, setRecord] = useState<CampaignRecord | null>(null),
    [mobile, setMobile] = useState(false),
    [panel, setPanel] = useState("Conversation"),
    [revising, setRevising] = useState(false),
    [error, setError] = useState(""),
    [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    [answer, setAnswer] = useState(""),
    [assignments, setAssignments] = useState<Assignment[]>([]);
  const retry = useRef<{ key: string; body: unknown } | null>(null);
  function apply(v: View) {
    setView(v);
    setAssignments(
      v.party.map(
        (c) =>
          v.activity?.assignments.find((a) => a.characterId === c.id) ?? {
            characterId: c.id,
            activity: "Rest",
            description: "",
          },
      ),
    );
  }
  async function load() {
    try {
      const r = await fetch(
          `/api/gameplay?campaignId=${encodeURIComponent(campaignId)}`,
          { cache: "no-store" },
        ),
        v = await r.json();
      if (!r.ok) throw Error(v.error);
      const presentation = await fetch(
          "/api/gameplay/presentation?" +
            new URLSearchParams({ campaignId, actorId: v.actorId }),
          { cache: "no-store" },
        ),
        record = await presentation.json();
      if (!presentation.ok) throw Error(record.error);
      setRecord(record);
      apply(v);
      setError("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not load saved activity",
      );
    }
  }
  useEffect(() => {
    void load();
  }, [campaignId]); // The page reads Phase 7 only; it never creates a legacy activity form.
  const transcriptPane = useRef<HTMLDivElement | null>(null);
  const followLatest = useRef(true);
  const bypassChronicle = useRef(false);
  const [nightReview, setNightReview] = useState<{
    type: "declare";
    text: string;
  } | null>(null);
  useEffect(() => {
    if (panel !== "Conversation" || !followLatest.current) return;
    const frame = requestAnimationFrame(() => {
      transcriptPane.current
        ?.querySelector(".phase7-conversation .message:last-of-type")
        ?.scrollIntoView({ block: "end" });
    });
    return () => cancelAnimationFrame(frame);
  }, [panel, record?.session.messages.length]);
  useEffect(() => {
    if (nightReview)
      requestAnimationFrame(() => {
        if (transcriptPane.current) transcriptPane.current.scrollTop = 0;
      });
  }, [nightReview]);
  useEffect(() => {
    setNightReview(null);
  }, [view?.clock.date, view?.clock.quarter]);
  const currentView = useRef<View | null>(null);
  currentView.current = view;
  useEffect(() => {
    const id = setInterval(async () => {
      try {
        const r = await fetch(
            "/api/gameplay?" + new URLSearchParams({ campaignId }),
            { cache: "no-store" },
          ),
          v = await r.json();
        if (!r.ok) return;
        const old = currentView.current;
        if (
          old &&
          (old.campaignRevision !== v.campaignRevision ||
            old.activity?.id !== v.activity?.id ||
            old.activity?.revision !== v.activity?.revision ||
            JSON.stringify(old.gmTurns) !== JSON.stringify(v.gmTurns))
        ) {
          const p = await fetch(
            "/api/gameplay/presentation?" +
              new URLSearchParams({ campaignId, actorId: v.actorId }),
            { cache: "no-store" },
          );
          if (p.ok) setRecord(await p.json());
          setView(v);
          if (
            old.activity?.id !== v.activity?.id ||
            old.activity?.revision !== v.activity?.revision
          )
            setAssignments(
              v.party.map(
                (ch: View["party"][number]) =>
                  v.activity?.assignments.find(
                    (a: Assignment) => a.characterId === ch.id,
                  ) ?? {
                    characterId: ch.id,
                    activity: "Rest",
                    description: "",
                  },
              ),
            );
        }
      } catch {}
    }, 1600);
    return () => clearInterval(id);
  }, [campaignId]);
  async function submit(
    input:
      | { type: "declare"; text: string }
      | { type: "plan" | "revise"; assignments: Assignment[] },
  ) {
    if (!view || busy) return;
    if (
      view.dailyChronicle &&
      view.isTableGM &&
      view.clock.quarter === "Night" &&
      input.type === "declare" &&
      !bypassChronicle.current &&
      sharedCompletionIntent(input.text, view.clock.quarter)?.error === null
    ) {
      setNightReview(input);
      return;
    }
    bypassChronicle.current = false;
    followLatest.current = true;
    setBusy(true);
    setError("");
    let commandView = view;
    if (
      view.completion &&
      input.type === "declare" &&
      /\b(complete|finish(?:ed)?|advance|settle in for the night|return to camp)\b/i.test(
        input.text,
      )
    ) {
      try {
        const response = await fetch(
            "/api/gameplay?" +
              new URLSearchParams({ campaignId, actorId: view.actorId }),
            { cache: "no-store" },
          ),
          fresh = await response.json();
        if (!response.ok) throw Error(fresh.error);
        if (
          fresh.run?.id !== view.run?.id ||
          fresh.activity?.id !== view.activity?.id ||
          fresh.clock.quarter !== view.clock.quarter ||
          fresh.clock.date !== view.clock.date
        )
          throw Error(
            "The intended activity changed. Refresh before completing it.",
          );
        commandView = fresh;
      } catch (e) {
        setError((e as Error).message);
        setBusy(false);
        return;
      }
    }
    const key = JSON.stringify(input);
    if (retry.current?.key !== key)
      retry.current = {
        key,
        body: {
          ...input,
          campaignId,
          actorId: view.actorId,
          operationId: crypto.randomUUID(),
          campaignRevision: commandView.campaignRevision,
          activityRevision: commandView.activity?.revision ?? null,
          ...(view.activity ? { activityId: view.activity.id } : {}),
          runId: view.run?.id,
        },
      };
    try {
      const r = await fetch(
          input.type === "declare"
            ? "/api/gameplay/conversation"
            : "/api/gameplay",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(retry.current.body),
          },
        ),
        v = await r.json();
      if (!r.ok) {
        retry.current = null;
        throw Error(v.error);
      }
      apply(v.view);
      if (v.view.campaignRevision !== view.campaignRevision) {
        const p = await fetch(
          "/api/gameplay/presentation?" +
            new URLSearchParams({ campaignId, actorId: v.view.actorId }),
          { cache: "no-store" },
        );
        if (p.ok) setRecord(await p.json());
      }
      setRevising(false);
      followLatest.current = true;
      setAnswer(v.providerError ? "" : v.text);
      if (v.providerError) setError(v.providerError.message);
      retry.current = null;
      if (input.type === "declare" && !v.providerError) setText("");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Request interrupted. Retry the same declaration safely.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!view || !record)
    return (
      <main className="loading-screen">
        <h1>Ravenland Chronicles</h1>
        <p role="status">Loading the saved campaign…</p>
        {error && <p role="alert">{error}</p>}
      </main>
    );
  if (view.simpleMode) return <SimpleGameplay view={view} record={record} onChanged={load} />;
  const openSheet = (id: string) => {
    window.open(
      `/campaigns/${campaignId}/characters/${id}`,
      "ravenland-character-" + id,
      "width=1200,height=900",
    );
    setMobile(false);
  };
  return (
    <div className="app-shell">
      <CampaignHeader
        session={record.session}
        campaignId={campaignId}
        mobile={mobile}
        onMenu={() => setMobile(!mobile)}
        aiProvider="phase7"
      />
      <div className="workspace">
        <div className={mobile ? "sidebar-wrap open" : "sidebar-wrap"}>
          <Sidebar
            session={record.session}
            campaignId={campaignId}
            phase7
            onCharacter={openSheet}
          />
        </div>
        {mobile && (
          <button
            className="mobile-scrim"
            aria-label="Close sidebar"
            onClick={() => setMobile(false)}
          />
        )}
        <main
          className={
            "main-column phase7-main" +
            (panel === "Conversation" && view.gmFoundation
              ? " fixed-conversation"
              : "")
          }
        >
          <nav className="nav-tabs" aria-label="Campaign tools">
            <div className="story-tab">
              <Feather size={16} />
              <div className="story-heading">
                <span className="story-chapter">THE RAVENLAND CHRONICLES</span>
                <h1>{view.clock.location}</h1>
              </div>
            </div>
            <div className="tool-tabs">
              {tools.map((t) => (
                <button
                  key={t.name}
                  aria-label={t.name}
                  title={t.name}
                  onClick={() => setPanel(t.name)}
                >
                  <t.icon size={16} />
                  <span>{t.name}</span>
                </button>
              ))}
            </div>
          </nav>
          <div
            className={
              "phase7-content" +
              (panel === "Conversation" && view.gmFoundation
                ? " conversation-layout"
                : "")
            }
          >
            {error && (
              <div role="alert" className="storage-error">
                {error}{" "}
                <button onClick={() => void load()}>
                  Refresh saved activity
                </button>
              </div>
            )}
            {panel === "Map" ? (
              <section>
                <h2>Map</h2>
                <p>
                  Inspect the map; the party remains at {view.clock.hex}. Travel
                  becomes available in Phase 7.0E.
                </p>
                <HexMap
                  record={record}
                  readOnly
                  onPlanJourney={() => setError(phase7Capability)}
                  onOpenJournal={() => setPanel("Journal")}
                />
              </section>
            ) : panel === "Journal" ? (
              view.campaignKnowledge ? (
                <>
                  <DailyChronicle view={view} onChanged={() => void load()} />
                  <CampaignKnowledge
                    view={view}
                    onChanged={() => void load()}
                    onOpenSource={(id) => {
                      setPanel("Conversation");
                      setTimeout(
                        () =>
                          document
                            .getElementById("message-" + id)
                            ?.scrollIntoView({ block: "center" }),
                        100,
                      );
                    }}
                  />
                </>
              ) : (
                <section>
                  <h2>Journal & history</h2>
                  {record.session.journal.map((e) => (
                    <article key={e.id}>
                      <h3>{e.title}</h3>
                      <p>{e.text}</p>
                    </article>
                  ))}
                  {record.session.messages.map((e) => (
                    <article key={e.id}>
                      <b>{e.author}</b>
                      <p>{e.text}</p>
                    </article>
                  ))}
                  {view.events
                    .filter(
                      (e) => !view.sharedPlay || e.kind !== "quarter_completed",
                    )
                    .map((e) => (
                      <article key={e.id}>
                        <b>{e.kind.replaceAll("_", " ")}</b>
                        <p>{e.input}</p>
                        <p>{e.text}</p>
                      </article>
                    ))}
                </section>
              )
            ) : panel === "Characters" ? (
              <section>
                <h2>The party</h2>
                {view.party.map((c) => (
                  <article key={c.id}>
                    <h3>{c.name}</h3>
                    <p>{c.profession}</p>
                    <button
                      className="quiet-button"
                      onClick={() => openSheet(c.id)}
                    >
                      Open {c.name} character sheet
                    </button>
                  </article>
                ))}
              </section>
            ) : panel === "Image Library" ? (
              <section>
                <h2>Image Library</h2>
                <p>
                  Assets belong to this isolated profile. To adopt older
                  artwork, upload the original files here with their category;
                  existing portraits and map associations remain unchanged.
                  Cross-profile database copying is not required.
                </p>
                <ImageLibraryPanel
                  campaignId={campaignId}
                  onScene={
                    view.sharedPlay && view.isTableGM
                      ? async (image) => {
                          const r = await fetch("/api/gameplay/shared", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              campaignId,
                              actorId: view.actorId,
                              runId: view.run!.id,
                              operationId: crypto.randomUUID(),
                              operation: "scene",
                              imageId: image.id,
                              reason:
                                "Show the selected campaign artwork: " +
                                image.name,
                            }),
                          });
                          const result = await r.json();
                          if (!r.ok) throw Error(result.error);
                          await load();
                        }
                      : undefined
                  }
                />
              </section>
            ) : panel === "Rules Library" ? (
              <section>
                <h2>Rules Library</h2>
                {view.isTableGM ? (
                  <SourcebookLibraryPanel
                    campaignId={campaignId}
                    localGM={view.sharedPlay && view.isTableGM}
                  />
                ) : (
                  <p>Private source administration requires Table GM access.</p>
                )}
              </section>
            ) : panel === "Campaign Settings" ? (
              <section>
                <h2>Campaign Settings</h2>
                <p>{record.session.campaign.description}</p>
                <p>Tone: {record.session.campaign.settings.tone}</p>
                <p>
                  House rules:{" "}
                  {record.session.campaign.settings.houseRules ||
                    "None recorded"}
                </p>
                <p>
                  The existing server-side AI configuration, Table GM
                  assignment, sourcebook administrator token and player grants
                  remain in this profile. Current state corrections and gameplay
                  transitions require their Phase 7 operations.
                </p>
                <p>Current campaign: {view.campaignName}</p>
              </section>
            ) : panel === "Journey Settings" ? (
              <section aria-label="Authoritative campaign state">
                <h2>Journey Settings</h2>
                <dl>
                  <dt>Date</dt>
                  <dd>{view.clock.displayDate}</dd>
                  <dt>Quarter</dt>
                  <dd data-testid="current-quarter">{view.clock.quarter}</dd>
                  <dt>Location</dt>
                  <dd>
                    {view.clock.location} · {view.clock.hex}
                  </dd>
                  <dt>Terrain</dt>
                  <dd>{view.clock.terrain}</dd>
                  <dt>Weather</dt>
                  <dd>{view.clock.weather}</dd>
                  <dt>Daily supplies checkpoint</dt>
                  <dd>{view.consumptionCheckpoint}</dd>
                  <dt>Campsite</dt>
                  <dd>{view.clock.campsite ?? "None established"}</dd>
                </dl>
                <p>
                  {view.completion
                    ? "The Phase 7 engine applies verified stationary consequences and advances a ready, authorized quarter once."
                    : phase7Capability}
                </p>
              </section>
            ) : (
              <div className="phase7-conversation-frame">
                <section className="phase7-quarter" aria-label="Saved activity">
                  <div>
                    <span className="eyebrow">
                      {view.gmFoundation
                        ? "CURRENT SCENE"
                        : "QUARTER-DAY ACTIVITIES"}
                    </span>
                    <h2>
                      <span data-testid="current-quarter">
                        {view.clock.quarter}
                      </span>{" "}
                      · {view.clock.displayDate}
                    </h2>
                    {!view.gmFoundation && (
                      <p data-testid="activity-status">
                        {view.activity?.status ?? "Awaiting declaration"}
                      </p>
                    )}
                  </div>
                  {view.activity && !view.gmFoundation && (
                    <ul>
                      {view.activity.assignments.map((a) => (
                        <li key={a.characterId}>
                          {view.party.find((c) => c.id === a.characterId)?.name}
                          : {a.activity}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p>
                    {view.gmFoundation
                      ? `${view.clock.location} · ${view.clock.hex} · ${view.clock.weather}`
                      : view.sharedPlay
                        ? "Tell the GM what you do. Roll normally; saved results update the campaign."
                        : view.completion
                          ? "The current quarter advances only after its verified procedures and decisions are resolved."
                          : "Time has not advanced. Activity consequences remain unapplied."}
                  </p>
                </section>
                <div className="session-divider">
                  <span />A NEW PATH UNFOLDS
                  <span />
                </div>

                <div
                  className="phase7-gameplay-scroll"
                  ref={transcriptPane}
                  onScroll={() => {
                    const pane = transcriptPane.current,
                      last = pane?.querySelector(
                        ".phase7-conversation .message:last-of-type",
                      );
                    if (pane && last) {
                      const p = pane.getBoundingClientRect(),
                        r = last.getBoundingClientRect();
                      followLatest.current =
                        r.bottom <= p.bottom + 80 && r.bottom >= p.top;
                    }
                  }}
                  tabIndex={0}
                  aria-label="Scrollable adventure"
                >
                  {view.dailyChronicle &&
                    view.isTableGM &&
                    view.clock.quarter === "Night" && (
                      <DailyChronicle
                        view={view}
                        requested={!!nightReview}
                        onChanged={() => void load()}
                        onContinue={
                          nightReview
                            ? () => {
                                const input = nightReview;
                                setNightReview(null);
                                bypassChronicle.current = true;
                                void submit(input);
                              }
                            : undefined
                        }
                      />
                    )}
                  {!view.gmFoundation &&
                    (view.sharedPlay ? (
                      <SharedPlayPanel
                        view={view}
                        onChanged={() => void load()}
                      />
                    ) : (
                      <GameplayQuarter
                        view={view}
                        onChanged={() => void load()}
                      />
                    ))}
                  <section
                    className="conversation phase7-conversation"
                    aria-label="Saved planning conversation"
                    role="log"
                  >
                    {!view.events.length && (
                      <article className="message">
                        <div className="message-text">
                          <b>Game Master</b>
                          <p>
                            The party is at {view.clock.location}, in the{" "}
                            {view.clock.terrain}. It is {view.clock.quarter}.
                            What does the party do?
                          </p>
                          <p>
                            {view.gmFoundation ? (
                              "Describe what your character does or ask the GM about the scene."
                            ) : (
                              <>
                                Declare one stationary activity per character.
                                Example: {example}
                              </>
                            )}
                          </p>
                        </div>
                      </article>
                    )}
                    {view.sharedPlay &&
                      record.session.messages
                        .filter(
                          (m) =>
                            !(
                              view.sharedPlay &&
                              m.role === "player" &&
                              /^Pending dice:/.test(m.text)
                            ),
                        )
                        .map((m) => (
                          <article
                            id={"message-" + m.id}
                            key={m.id}
                            className="message"
                          >
                            <b>{m.author}:</b>
                            {m.createdAt && (
                              <time
                                dateTime={m.createdAt}
                                style={{ marginLeft: "0.5rem" }}
                              >
                                {new Date(m.createdAt).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </time>
                            )}
                            <p>{m.text}</p>
                            {m.sceneImageId && (
                              <img
                                style={{ maxWidth: "100%" }}
                                src={
                                  "/api/images/" +
                                  m.sceneImageId +
                                  "?campaignId=" +
                                  campaignId
                                }
                                alt={m.text}
                              />
                            )}
                          </article>
                        ))}
                    {view.events
                      .filter(
                        (e) =>
                          !view.gmFoundation &&
                          (!view.sharedPlay || e.kind !== "quarter_completed"),
                      )
                      .map((e) => (
                        <article
                          className="message"
                          key={e.id}
                          id={"phase7-event-" + e.id}
                        >
                          <div className="message-text">
                            {e.input && (
                              <p>
                                <b>Party:</b> {e.input}
                              </p>
                            )}
                            <p>
                              <b>Game Master:</b> {e.text}
                            </p>
                          </div>
                        </article>
                      ))}
                    {answer &&
                      !record.session.messages.some((m) => m.text === answer) &&
                      !view.events.some(
                        (e) =>
                          e.text === answer || e.text.startsWith(answer + "\n"),
                      ) && <p role="status">{answer}</p>}
                  </section>
                  {!view.sharedPlay && view.activity && view.rolls && (
                    <GameplayRolls
                      unified={!!view.completion}
                      compact
                      key={view.run?.id ?? view.activity.id}
                      campaignId={campaignId}
                      activity={view.activity}
                      party={view.party}
                      actorId={view.actorId}
                      isTableGM={view.isTableGM}
                      initial={view.rolls}
                      onChanged={() => void load()}
                    />
                  )}
                  {view.gmFoundation && (
                    <SharedPlayPanel
                      view={view}
                      onChanged={() => void load()}
                    />
                  )}
                  <details open={revising || undefined} id="phase7-planner">
                    <summary>
                      Optional activity planner
                      {revising ? " · Revise Activity Plan" : ""}
                    </summary>
                    <p>
                      {revising
                        ? "Review every assignment. Revision is allowed only before saved dice."
                        : "This saves the same activity as conversation."}
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submit({
                          type: revising ? "revise" : "plan",
                          assignments,
                        });
                      }}
                    >
                      {assignments.map((a, i) => (
                        <label key={a.characterId}>
                          {view.party.find((c) => c.id === a.characterId)?.name}
                          <select
                            aria-label={
                              view.party.find((c) => c.id === a.characterId)
                                ?.name
                            }
                            value={a.activity}
                            onChange={(e) =>
                              setAssignments((old) =>
                                old.map((v, j) =>
                                  j === i
                                    ? {
                                        ...v,
                                        activity: e.target
                                          .value as Assignment["activity"],
                                      }
                                    : v,
                                ),
                              )
                            }
                          >
                            {stationaryActivities.map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                          {a.activity === "Other" && (
                            <input
                              aria-label="Other activity description"
                              value={a.description}
                              onChange={(e) =>
                                setAssignments((old) =>
                                  old.map((v, j) =>
                                    j === i
                                      ? { ...v, description: e.target.value }
                                      : v,
                                  ),
                                )
                              }
                            />
                          )}
                        </label>
                      ))}
                      <button className="quiet-button" disabled={busy}>
                        {revising
                          ? "Confirm revised activity plan"
                          : "Save party plan"}
                      </button>
                      {revising && (
                        <button
                          type="button"
                          className="quiet-button"
                          onClick={() => setRevising(false)}
                        >
                          Cancel revision
                        </button>
                      )}
                    </form>
                  </details>
                  <GameplayTesting
                    view={view}
                    onChanged={() => {
                      retry.current = null;
                      setRevising(false);
                      void load();
                    }}
                    onRevise={() => {
                      setRevising(true);
                      document
                        .getElementById("phase7-planner")
                        ?.scrollIntoView({ block: "center" });
                    }}
                  />
                  <details>
                    <summary>Advanced Diagnostics</summary>
                    <p>
                      Phase {view.milestone} · activity{" "}
                      <span data-testid="activity-id">
                        {view.activity?.id ?? "none"}
                      </span>{" "}
                      · revision {view.activity?.revision ?? 0}
                    </p>
                    <pre>
                      {JSON.stringify(
                        {
                          run: view.run,
                          blockers: view.blockers,
                          capabilities: view.capabilities,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </details>
                </div>
                <div className="composer-area">
                  <div className="composer">
                    <div className="composer-header">
                      <span>YOUR NEXT MOVE</span>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submit({ type: "declare", text });
                      }}
                    >
                      <label className="sr-only" htmlFor="party-declaration">
                        Party declaration
                      </label>
                      <textarea
                        id="party-declaration"
                        aria-label="Party declaration"
                        value={text}
                        maxLength={3000}
                        onChange={(e) => setText(e.target.value)}
                        placeholder="What do you do?"
                        required
                      />
                      <div className="composer-bottom">
                        <button
                          className="send-button"
                          aria-label="Tell the GM"
                          disabled={busy || view.stale || !text.trim()}
                        >
                          {busy ? "…" : <Send size={17} />}
                        </button>
                      </div>
                    </form>
                  </div>
                  <p className="composer-footnote">
                    {view.completion
                      ? "The Phase 7 engine applies verified stationary consequences and advances a ready, authorized quarter once."
                      : phase7Capability}
                  </p>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
