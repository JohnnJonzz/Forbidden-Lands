"use client";
import { EncounterPacing } from './encounter-pacing';
import { EnvironmentReview } from './environment-review';
import { useEffect, useRef, useState } from "react";
import type { gameplayView } from "@/server/gameplay/service";
import type { CampaignRecord } from "@/lib/types";
import { CampaignHeader } from "./campaign-header";
import { Sidebar } from "./sidebar";
import { HexMap } from "./hex-map";
import { CampaignKnowledge } from "./campaign-knowledge";
import { DailyChronicle } from "./daily-chronicle";
import {allowPanelClose} from "./rule-draft-guard";
import { CampaignRulesLibrary } from "./campaign-rules-library";
import { ImageLibraryPanel } from "./image-library-panel";
import {
  MessageSquare,
  Users,
  Map as MapIcon,
  BookOpen,
  Image as ImageIcon,
  Settings,
  Send,
} from "lucide-react";
import type {RollAttachmentNotice} from "@/lib/dice/attachment";
import { imageUrl } from "@/lib/images";
type View = ReturnType<typeof gameplayView>;
export function SimpleGameplay({
  view,
  record,
  onChanged,
}: {
  view: View;
  record: CampaignRecord;
  onChanged: () => Promise<void>;
}) {
  const [panel, setPanel] = useState("Conversation"),
    [mobile, setMobile] = useState(false),
    [actor, setActor] = useState(view.actorId),
    [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [reason, setReason] = useState(""),
    [character, setCharacter] = useState(view.actorId),
    [condition, setCondition] = useState("cold"),
    [value, setValue] = useState(false),
    [hex, setHex] = useState(view.clock.hex);
  const pending = useRef<{
      path: string;
      body: Record<string, unknown>;
    } | null>(null),
    scroll = useRef<HTMLDivElement>(null);
  const draftText=useRef(text);draftText.current=text;
  const attached=useRef(new Map<string,string>()),attaching=useRef(new Set<string>());
  useEffect(()=>{
    let alive=true;
    const attach=async(d:RollAttachmentNotice)=>{
      if(d?.campaignId!==view.campaignId||attaching.current.has(d.rollId)||d.refreshOnly&&!draftText.current.includes('[Saved roll: '+d.rollId+']'))return;
      attaching.current.add(d.rollId);
      try{
        const r=await fetch('/api/gameplay/roll-attachment?'+new URLSearchParams({campaignId:d.campaignId,characterId:d.characterId,rollId:d.rollId}),{cache:'no-store'}),data=await r.json();
        if(!r.ok)throw Error(data.error);
        if(!alive)return;
        const previous=attached.current.get(d.rollId);
        setText(t=>previous&&t.includes(previous)?t.replace(previous,data.summary):t.includes('[Saved roll: '+d.rollId+']')?t.replace(new RegExp('\\[Saved roll: '+d.rollId+'\\][\\s\\S]*?\\[/Saved roll\\]'),data.summary):t.includes(data.summary)?t:(t?t+'\n\n':'')+data.summary);
        attached.current.set(d.rollId,data.summary);if(allowPanelClose())setPanel('Conversation');setError('');
        if(view.party.some(c=>c.id===data.characterId&&c.mayAct))setActor(data.characterId);
        setTimeout(()=>document.getElementById('simple-message')?.focus(),0);
        try{const key='ravenland:composer:'+d.campaignId,stored=JSON.parse(localStorage.getItem(key)??'{}');if(stored.rollId===d.rollId){delete stored.rollId;delete stored.characterId;localStorage.setItem(key,JSON.stringify(stored));}}catch{}
      }catch(e){if(alive)setError((e as Error).message);}finally{attaching.current.delete(d.rollId);}
    };
    const event=(e:Event)=>void attach((e as CustomEvent<RollAttachmentNotice>).detail);
    const channel='BroadcastChannel'in window?new BroadcastChannel('ravenland:dice-attachments'):null;
    const remote=(e:MessageEvent)=>void attach(e.data);
    window.addEventListener('ravenland:attach-roll',event);channel?.addEventListener('message',remote);
    try{const d=JSON.parse(localStorage.getItem('ravenland:composer:'+view.campaignId)??'{}');if(d.rollId)void attach({...d,campaignId:view.campaignId});}catch{}
    return()=>{alive=false;window.removeEventListener('ravenland:attach-roll',event);channel?.close();};
  },[view.campaignId]);
  useEffect(() => {
    scroll.current
      ?.querySelector(".message:last-child")
      ?.scrollIntoView({ block: "nearest" });
  }, [record.session.messages.length]);
  async function send(path: string, body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    const request =
      pending.current?.path === path &&
      JSON.stringify({
        ...pending.current.body,
        operationId: null,
        revision: null,
        campaignRevision: null,
      }) ===
        JSON.stringify({
          ...body,
          operationId: null,
          revision: null,
          campaignRevision: null,
        })
        ? pending.current
        : { path, body: { ...body, operationId: crypto.randomUUID() } };
    pending.current = request;
    try {
      const r = await fetch(path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request.body),
        }),
        d = await r.json();
      if (!r.ok) {
        pending.current = null;
        throw Error(d.error ?? "Request failed.");
      }
      pending.current = null;
      if (d.providerError) {
        if (d.worldTransition || d.timeTransition) pending.current = request;
        throw Error(d.providerError.message);
      }
      if (path.endsWith("/conversation")) setText(current=>current===body.text?"":current);
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }
  const envelope = {
    campaignId: view.campaignId,
    actorId: actor,
    runId: view.run!.id,
  };
  const act = (operation: string, extra: Record<string, unknown> = {}) =>
    send("/api/gameplay/simple", {
      ...envelope,
      revision: view.campaignRevision,
      operation,
      reason,
      ...extra,
    });
  const sheet = (id: string) => {
    window.open(
      `/campaigns/${view.campaignId}/characters/${id}`,
      "ravenland-character-" + id,
      "width=1200,height=900",
    );
    setMobile(false);
  };
  const icons: Record<string, typeof MessageSquare> = {
    Conversation: MessageSquare,
    Characters: Users,
    Map: MapIcon,
    Journal: BookOpen,
    "Image Library": ImageIcon,
    "Rules Library": BookOpen,
    "Table GM": Settings,
  };
  const tabs = [
    "Conversation",
    "Characters",
    "Map",
    "Journal",
    "Image Library",
    "Rules Library",
    ...(view.isTableGM ? ["Table GM"] : []),
  ];
  return (
    <div className="app-shell">
      <CampaignHeader
        session={record.session}
        campaignId={view.campaignId}
        mobile={mobile}
        onMenu={() => setMobile(!mobile)}
        aiProvider="phase7"
      />
      <div className="workspace">
        <div className={mobile ? "sidebar-wrap open" : "sidebar-wrap"}>
          <Sidebar
            session={record.session}
            campaignId={view.campaignId}
            phase7
            simpleMode
            onCharacter={sheet}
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
            (panel === "Conversation" ? " fixed-conversation" : "")
          }
        >
          <nav className="nav-tabs" aria-label="Campaign tools">
            <div className="story-tab">
              <h1>{view.clock.location}</h1>
            </div>
            <div className="tool-tabs">
              {tabs.map((t) => (
                <button
                  key={t}
                  aria-label={t}
                  title={t}
                  onClick={() => {if(allowPanelClose())setPanel(t);}}
                >
                  {(() => {
                    const Icon = icons[t];
                    return (
                      <>
                        <Icon size={16} />
                        <span>{t}</span>
                      </>
                    );
                  })()}
                </button>
              ))}
            </div>
          </nav>
          <div
            className={
              "phase7-content" +
              (panel === "Conversation" ? " conversation-layout" : "")
            }
          >
            {panel === "Conversation" ? (
              <>
                <section className="phase7-quarter phase72-scene">
                  <span className="eyebrow">CURRENT SCENE</span>
                  <h2>
                    <span data-testid="current-quarter">
                      {view.clock.quarter}
                    </span>{" "}
                    · {view.clock.displayDate}
                  </h2>
                  <p>
                    {view.clock.location} · {view.clock.hex} ·{" "}
                    {view.clock.weather}
                  </p>
                </section>
                <div className="session-divider">
                  <span />A NEW PATH UNFOLDS
                  <span />
                </div>
                <div
                  className="phase7-gameplay-scroll"
                  ref={scroll}
                  tabIndex={0}
                  aria-label="Scrollable adventure"
                >
                  <section
                    className="conversation phase7-conversation"
                    role="log"
                    aria-label="AI GM Conversation"
                  >
                    {!record.session.messages.length && (
                      <p>
                        Begin your adventure. Ask the AI GM to introduce the
                        scene, or describe what your character does.
                      </p>
                    )}
                    {record.session.messages
                      .filter((m) => !/^Pending dice:/i.test(m.text))
                      .map((m) => (
                        <article
                          className={
                            "message " +
                            (m.role === "player"
                              ? "player-message"
                              : "gm-message")
                          }
                          id={"message-" + m.id}
                          key={m.id}
                        >
                          <div className="message-text">
                            <b>{m.author}</b>
                            <p style={{ whiteSpace: "pre-wrap" }}>{m.text}</p>
                            {m.sceneImageId && (
                              <img
                                className="ai-scene-image"
                                src={imageUrl(m.sceneImageId, view.campaignId)}
                                alt={m.visual?.label??"Scene selected from the campaign image library"}
                                onError={e=>{e.currentTarget.hidden=true;}}
                              />
                            )}
                          </div>
                        </article>
                      ))}
                  </section>
                  <details>
                    <summary>
                      Shared dice history ({record.session.dice?.length ?? 0})
                    </summary>
                    <ul>
                      {record.session.dice?.slice(-24).map((d) => (
                        <li key={d.id}>
                          {view.party.find((c) => c.id === d.characterId)?.name}{" "}
                          · {d.phase7?.resource ?? d.result.skill} ·{" "}
                          {d.metadata.utility?.kind === "Custom"
                            ? d.metadata.utility.total
                            : `${d.result.successes} successes`}
                          {d.result.pushed ? " · pushed" : ""} ·{" "}
                          {d.phase7?.clock?.date} {d.phase7?.clock?.quarter}
                        </li>
                      ))}
                    </ul>
                    <p>
                      Roll normally from a character sheet. Ask the GM to
                      interpret the saved result.
                    </p>
                  </details>
                </div>
                <div className="composer-area">
                  <div className="composer">
                    <label>
                      Acting as
                      <select
                        aria-label="Acting as"
                        value={actor}
                        onChange={(e) => setActor(e.target.value)}
                      >
                        {view.party
                          .filter((c) => c.mayAct)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void send("/api/gameplay/conversation", {
                          ...envelope,
                          type: "declare",
                          text,
                          campaignRevision: view.campaignRevision,
                          activityRevision: null,
                        });
                      }}
                    >
                      <label className="sr-only" htmlFor="simple-message">
                        Party declaration
                      </label>
                      <textarea
                        id="simple-message"
                        aria-label="Party declaration"
                        required
                        maxLength={3000}
                        placeholder="What do you do?"
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                      />
                      <button
                        className="send-button"
                        aria-label="Tell the GM"
                        disabled={busy || !text.trim()}
                      >
                        {busy ? "…" : <Send size={17} />}
                      </button>
                    </form>
                  </div>
                  {error && <p role="alert">{error}</p>}
                </div>
              </>
            ) : panel === "Characters" ? (
              <section>
                <h2>Characters</h2>
                {view.party.map((c) => (
                  <p key={c.id}>
                    {c.name} · {c.profession}{" "}
                    <button onClick={() => sheet(c.id)}>
                      Open {c.name} character sheet
                    </button>
                  </p>
                ))}
              </section>
            ) : panel === "Map" ? (
              <section>
                <h2>Map</h2>
                <p>
                  Party location: {view.clock.hex}. The Table GM can place the
                  party on a known hex; this spends no time.
                </p>
                <HexMap
                  record={record}
                  readOnly
                  onPlanJourney={() => {}}
                  onOpenJournal={() => setPanel("Journal")}
                />
              </section>
            ) : panel === "Journal" ? (
              <>
                <DailyChronicle
                  view={view}
                  onChanged={() => void onChanged()}
                />
                <CampaignKnowledge
                  view={view}
                  onChanged={() => void onChanged()}
                  onOpenSource={() => setPanel("Conversation")}
                />
              </>
            ) : panel === "Rules Library" ? (
              <CampaignRulesLibrary
                campaignId={view.campaignId}
                isTableGM={view.isTableGM}
              />
            ) : panel === "Image Library" ? (
              <ImageLibraryPanel
                campaignId={view.campaignId}
                sceneBusy={busy}
                onClearScene={view.isTableGM?async()=>{await send('/api/gameplay/shared',{...envelope,operation:'scene',imageId:null,reason:'Table GM cleared the current scene image.'});}:undefined}
                onScene={
                  view.isTableGM
                    ? async (image) => {
                        await send("/api/gameplay/shared", {
                          ...envelope,
                          operation: "scene",
                          imageId: image.id,
                          reason: "Table GM selected a campaign scene image.",
                        });
                      }
                    : undefined
                }
              />
            ) : (
              <section className="simple-gm-controls">
                <h2>Table GM</h2>
                <p>
                  These explicit rulings update authoritative state.
                  Time changes through explicit Table GM instructions or completed journeys. Narration does not change conditions or move the party.
                </p>
                <label>
                  Reason
                  <input
                    aria-label="GM ruling reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={1000}
                  />
                </label>
                <button
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => void act("advance")}
                >
                  Advance Quarter-Day
                </button>
                <p>
                  {view.clock.displayDate} · {view.clock.quarter}
                </p>
                <label>
                  Character
                  <select
                    aria-label="Condition character"
                    value={character}
                    onChange={(e) => setCharacter(e.target.value)}
                  >
                    {view.party.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Condition
                  <select
                    aria-label="Condition"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                  >
                    {["cold", "hungry", "thirsty", "sleepy"].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={value}
                    onChange={(e) => setValue(e.target.checked)}
                  />
                  Condition present
                </label>
                <button
                  disabled={busy || reason.trim().length < 3}
                  onClick={() =>
                    void act("condition", {
                      characterId: character,
                      condition,
                      value,
                    })
                  }
                >
                  Apply condition ruling
                </button>
                <label>
                  Map hex
                  <input
                    aria-label="Party map hex"
                    value={hex}
                    onChange={(e) => setHex(e.target.value.toUpperCase())}
                  />
                </label>
                <button
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => void act("move", { hex })}
                >
                  Place party on map
                </button>
                <EnvironmentReview record={record} actorId={actor} weatherOnly />
                <EncounterPacing record={record} actorId={actor} />
              </section>
            )}
            {panel !== "Conversation" && error && <p role="alert">{error}</p>}
          </div>
        </main>
      </div>
    </div>
  );
}
