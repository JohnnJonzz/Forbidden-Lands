import {captureMinorFeature,geographicRecallQuery} from '../geography/features';
import {simpleMode} from "./simple-mode";
import {repeatedJournal,historicalRecall,supportedAccount} from "./living-continuity";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { SqliteCampaignRepository } from "../sqlite";
import type { CharacterPrincipal } from "../character-access";
import { requireCharacterAccess } from "../character-access";
import { tableGM } from "../narrative/authority";
import { SqliteMemoryRepository } from "../ai/memory";
import {
  memoryContentSchema,
  type MemoryContent,
  type Memory,
} from "../../lib/ai/schema";
import {
  captureSchema,
  journalKnowledgeSchema,
  type KnowledgeCapture,
} from "../../lib/campaign-knowledge";
import type { Session, JournalEntry } from "../../lib/types";
import { digest } from "./roll-store";
import { assertRun, testRun } from "./test-runs";
import { requireProfile } from "./profile";
import { writeStationarySession } from "./completion";
const now = () => new Date().toISOString();
export function knowledgeEnabled(repo: SqliteCampaignRepository, id: string) {
  return (
    !!repo.db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE name='phase7_knowledge_settings'",
      )
      .get() &&
    !!repo.db
      .prepare("SELECT 1 FROM phase7_knowledge_settings WHERE campaign_id=?")
      .get(id)
  );
}
const ref = (s: Session) => ({
  date: s.campaign.date,
  quarter: s.campaign.quarter,
  hex: s.campaign.hex,
});
const sceneRef = (s: Session) => ({
  ...ref(s),
  location: s.campaign.location,
  weather: s.campaign.weather,
  elapsedQuarters: s.calendarState?.elapsedQuarters ?? null,
  labelAliases: s.environment?.calendar?.labelAliases ?? [],
});
export function publicJournal(
  s: Session,
  visibleMemoryIds = new Set<string>(),
) {
  return s.journal
    .filter(
      (j) =>
        j.knowledge?.visibility !== "GM Only" &&
        j.knowledge?.review !== "archived",
    )
    .map((j) =>
      j.knowledge
        ? {
            ...j,
            knowledge: {
              ...j.knowledge,
              memoryIds: j.knowledge.memoryIds.filter((id) =>
                visibleMemoryIds.has(id),
              ),
            },
          }
        : j,
    );
}
function audit(
  repo: SqliteCampaignRepository,
  id: string,
  run: string,
  entry: string,
  kind: string,
  before: unknown,
  after: unknown,
  actor: string,
  reason: string,
) {
  repo.db
    .prepare("INSERT INTO phase7_knowledge_audit VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(
      randomUUID(),
      id,
      run,
      entry,
      kind,
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
      actor,
      reason,
      now(),
    );
}
export function captureKnowledge(
  repo: SqliteCampaignRepository,
  id: string,
  run: string,
  turn: string,
  replyId: string,
  raw: unknown,
) {
  if (!knowledgeEnabled(repo, id) || !raw) return null;
  assertRun(repo, id, run);
  if (!repo.db.isTransaction)
    throw Error("Knowledge capture belongs to the narrative transaction.");
  const prior = repo.db
    .prepare(
      "SELECT result_json FROM phase7_knowledge_captures WHERE campaign_id=? AND run_id=? AND turn_id=?",
    )
    .get(id, run, turn);
  if (prior) return JSON.parse(String(prior.result_json));
  const parsed = captureSchema.safeParse(raw);
  if (!parsed.success) return { ignored: true };
  const input = parsed.data,
    s = structuredClone(repo.get(id)!.session),
    reply = s.messages.find((m) => m.id === replyId);
  if (!reply || reply.role !== "gm")
    throw Error("Capture requires the saved GM response.");
  const player = s.messages.find((m) => m.id === turn && m.role === "player");
  const living=simpleMode(repo,id);
  if(living&&historicalRecall(player?.text??'')){input.memories=[];input.journal=undefined;}
  if(living&&geographicRecallQuery(player?.text??'')&&input.memories.some(m=>m.geography)){if(input.memories.every(m=>m.geography))input.journal=undefined;input.memories=input.memories.filter(m=>!m.geography);}

  const evidence = (e: { source: "reply" | "player"; excerpt: string }) => {
    const source = e.source === "reply" ? reply : player;
    return source && source.text.includes(e.excerpt) ? source : null;
  };
  const store = new SqliteMemoryRepository(repo),
    ids: string[] = [];
  let evidenceRejected = 0,minorCreated=0,minorReused=0;
  for (const m of input.memories) {
    const source = evidence(m.evidence);
    if (
      !source ||
      m.characterIds.some((c) => !s.characters.some((ch) => ch.id === c))
    ) {
      evidenceRejected++;
      continue;
    }
    if(living&&m.geography){
      const feature=captureMinorFeature(repo,id,s,run,m,source,input.geographyClaims);
      if(feature){ids.push(feature.memory.id);if(feature.created)minorCreated++;else minorReused++;}
      else evidenceRejected++;
      continue;
    }
    // A claim or suspicion is never silently promoted by automatic capture.
    const recordedSite=living&&m.category==='Location'?s.locations?.find(l=>l.status!=='Rumored'&&l.name.toLowerCase()===m.title.toLowerCase()):undefined;
    const kind = living&&['Location','Rumor'].includes(m.category)&&!recordedSite&&m.knowledgeKind!=='secret'?'rumor':living&&m.knowledgeKind==='fact'&&source.role==='player'?'claim':
      m.knowledgeKind === "fact" &&
      /\b(claims|alleges|says|suspects|believes|rumou?r)\b/i.test(m.summary)
        ? /suspects|believes/i.test(m.summary)
          ? "belief"
          : "claim"
        : m.knowledgeKind;
    const content: MemoryContent = {
      category: m.category,
      title: m.title,
      summary: m.summary,
      knowledgeKind: kind,
      visibility: kind === "secret" ? "GM Only" : "Party Known",
      importance: m.importance,
      characterIds: living&&m.category==='NPC'?[]:m.characterIds,
      npcIds: m.npcIds,
      hexIds: living?(['Location','Rumor'].includes(m.category)?(recordedSite?[recordedSite.hex]:[]):[s.campaign.hex]):[],
      faction: "",
      quest: "",
      storyState: "active",
    };
    const existingNPC=living&&m.category==='NPC'?store.list(id,false).find(old=>old.category==='NPC'&&old.visibility===content.visibility&&!old.targetMemoryId&&old.status!=='archived'&&(m.npcIds.includes(old.id)||old.title.toLowerCase()===m.title.toLowerCase())):undefined;
    if(existingNPC){
      content.title=existingNPC.title;
      if(existingNPC.status==='proposed'){ids.push(existingNPC.id);continue;}
    }
    const memory = store.propose(
      id,
      content,
      { kind: "chat", id: source.id },
      existingNPC?.id??null,
      {
        sourceType: "chat",
        sourceId: source.id,
        sessionId: run,
        excerpt: m.evidence.excerpt,
        origin: "AI-generated",
        claimType: kind === "fact" ? "event" : "statement",
        visibility: content.visibility,
        generatedBy: "shared-gm",
      },
    );
    if (memory) {
      ids.push(memory.id);
      // New NPC/site identity can be established by actual successful narration,
      // without a per-turn review chore. Never auto-edit existing/locked canon.
      if(living&&(m.category==='NPC'||m.category==='Location'&&!!recordedSite)&&!memory.targetMemoryId&&memory.status==='proposed'&&kind!=='secret'&&source.role==='gm'&&source.text.includes(m.summary)&&source.text.toLowerCase().includes(m.title.toLowerCase())&&!memory.canonWarnings?.length)
        store.review(id,memory.id,memory.revision,'approve','New evidence-backed narrative identity; no mechanics or existing canon changed.');
    }
  }
  // Repeating a known feature is not a new discovery. Distinct later events can still be Journaled.
  if(!minorCreated&&input.memories.length&&input.memories.every(m=>!!m.geography)&&(!minorReused||input.journal?.significance==='discovery'))input.journal=undefined;
  let journalId: string | null = null;
  if(living&&input.journal){const source=evidence(input.journal.evidence);if(source&&!supportedAccount(input.journal.text,source.text)){evidenceRejected++;input.journal=undefined;}}
  if (input.journal && !evidence(input.journal.evidence)) evidenceRejected++;
  if (input.journal && evidence(input.journal.evidence)) {
    const j = input.journal,
      source = evidence(j.evidence)!;
    if(living&&(/\b(claims|believes|suspects|alleges|rumou?r)\b/i.test(j.evidence.excerpt)||source.role==='player')&&!/\b(claim|belie|suspect|unverified|unresolved|account|rumou?r)/i.test(j.text)){
      j.title=('Reported account — '+j.title).slice(0,100);
      j.text=(source.role==='player'?'Player account (unverified): ':'Unverified NPC account: ')+j.evidence.excerpt;
    }

    const signature = digest({
      title: j.title.toLowerCase().trim(),
      text: j.text.toLowerCase().trim(),
      ...ref(s),
    });
    const duplicate = (living&&repeatedJournal(s.journal,j,s.campaign.hex)) || s.journal.some(
      (old) =>
        old.knowledge &&
        digest({
          title: old.title.toLowerCase().trim(),
          text: old.text.toLowerCase().trim(),
          date: old.knowledge.date,
          quarter: old.knowledge.quarter,
          hex: old.knowledge.hex,
        }) === signature,
    );
    if (!duplicate) {
      journalId = randomUUID();
      const entry: JournalEntry = {
        id: journalId,
        title: j.title,
        text: j.text,
        knowledge: journalKnowledgeSchema.parse({
          visibility: j.visibility,
          review: "unreviewed",
          ...ref(s),
          location: s.campaign.location,
          characterIds: s.characters.map((c) => c.id),
          npcIds: j.npcIds,
          decisions: j.decisions,
          discoveries: j.discoveries,
          objectives: j.objectives,
          sourceMessageIds: [source.id],
          memoryIds:
            j.visibility === "Party Known"
              ? ids.filter((mid) => store.get(id, mid, false))
              : ids,
          runId: run,
          turnId: turn,
          revision: 1,
          createdAt: now(),
          origin: "AI-generated",
        }),
      };
      s.journal.push(entry);
      audit(
        repo,
        id,
        run,
        journalId,
        "journal-capture",
        null,
        entry,
        "shared-gm",
        "Evidence-backed significant event; unreviewed account, not established canon.",
      );
    }
  }
  if (input.situation) {
    const before = repo.db
      .prepare("SELECT * FROM phase7_situations WHERE campaign_id=?")
      .get(id);
    repo.db
      .prepare(
        "INSERT INTO phase7_situations VALUES (?,?,?,?,?,?,?) ON CONFLICT(campaign_id) DO UPDATE SET run_id=excluded.run_id,source_message_id=excluded.source_message_id,scene_ref=excluded.scene_ref,summary_json=excluded.summary_json,revision=phase7_situations.revision+1,updated_at=excluded.updated_at",
      )
      .run(
        id,
        run,
        reply.id,
        JSON.stringify(sceneRef(s)),
        JSON.stringify(input.situation),
        1,
        now(),
      );
    audit(
      repo,
      id,
      run,
      id,
      "situation",
      before,
      input.situation,
      "shared-gm",
      "Current scene summary; does not change mechanical state.",
    );
  }
  if (journalId) writeStationarySession(repo, id, s);
  const result = {
    memoryIds: ids,
    evidenceRejected,
    journalId,
    situationUpdated: !!input.situation,
  };
  repo.db
    .prepare("INSERT INTO phase7_knowledge_captures VALUES (?,?,?,?)")
    .run(id, run, turn, JSON.stringify(result));
  return result;
}
export function captureKnowledgeSafely(
  repo: SqliteCampaignRepository,
  id: string,
  run: string,
  turn: string,
  replyId: string,
  raw: unknown,
) {
  if (!raw || !knowledgeEnabled(repo, id)) return undefined;
  repo.db.exec("SAVEPOINT knowledge_capture");
  try {
    const result = captureKnowledge(repo, id, run, turn, replyId, raw);
    repo.db.exec("RELEASE knowledge_capture");
    return {
      status: result?.ignored ? "ignored" : "saved",
      memoryCount: result?.memoryIds?.length ?? 0,
      journalAdded: !!result?.journalId,
      evidenceRejected: result?.evidenceRejected ?? 0,
    };
  } catch {
    repo.db.exec("ROLLBACK TO knowledge_capture");
    repo.db.exec("RELEASE knowledge_capture");
    return { status: "failed", reason: "memory_persistence_failed" };
  }
}
export function knowledgeContext(
  repo: SqliteCampaignRepository,
  id: string,
  query: string,
) {
  if (!knowledgeEnabled(repo, id)) return {};
  const s = repo.get(id)!.session,
    run = testRun(repo, id)!.id,
    row = repo.db
      .prepare(
        "SELECT * FROM phase7_situations WHERE campaign_id=? AND run_id=?",
      )
      .get(id, run),
    store = new SqliteMemoryRepository(repo);
  const context=simpleMode(repo,id)?[s.campaign.location,...s.messages.filter(m=>m.role==='gm').slice(-2).map(m=>m.text.slice(0,400)),...store.list(id,false).filter(m=>m.category==='NPC'&&query.toLowerCase().includes(m.title.toLowerCase())).map(m=>m.title)].join(' '):'';
  const words = [...new Set(query.toLowerCase().match(/[a-z]{4,}/g) ?? [])];
  const sceneWords=[...new Set(context.toLowerCase().match(/[a-z]{4,}/g)??[])];
  const entries = s.journal
    .filter(
      (j) =>
        j.knowledge?.visibility !== "GM Only" &&
        j.knowledge?.review !== "archived",
    )
    .map((j, i) => ({
      j,
      score:
        words.filter((w) => (j.title + " " + j.text).toLowerCase().includes(w))
          .length *
          10 +
        sceneWords.filter(w=>(j.title+' '+j.text).toLowerCase().includes(w)).length*2 +
        (j.knowledge?.hex===s.campaign.hex?3:0)+
        i / Math.max(1, s.journal.length),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ j }) => ({
      id: j.id,
      title: j.title,
      text: j.text.slice(0, 1600),
      knowledge: j.knowledge
        ? {
            chronicle: j.knowledge.chronicle,
            visibility: j.knowledge.visibility,
            review: j.knowledge.review,
            date: j.knowledge.date,
            quarter: j.knowledge.quarter,
            hex: j.knowledge.hex,
            location: j.knowledge.location,
            sourceMessageIds: j.knowledge.sourceMessageIds,
            memoryIds: j.knowledge.memoryIds,
            origin: j.knowledge.origin,
          }
        : undefined,
    }));
  const linked = [
    ...new Map(
      entries
        .flatMap((j) => j.knowledge?.memoryIds ?? [])
        .map((mid) => store.get(id, mid, false))
        .filter((m): m is Memory => !!m)
        .map((m) => [m.id, m]),
    ).values(),
  ];
  const memories = [
    ...new Map(
      [
        ...linked.filter((m) => ["approved", "corrected"].includes(m.status)),
        ...store.retrieve(id, query, s.campaign.hex),
      ].map((m) => [m.id, m]),
    ).values(),
  ]
    .slice(0, 6)
    .map((m) => ({
      id: m.id,
      title: m.title,
      summary: m.summary.slice(0, 2000),
      category: m.category,
      knowledgeKind:
        m.knowledgeKind ??
        (m.category === "Rumor" ? "rumor" : "legacy_unclassified"),
      status: m.status,
      source: m.source,
    }));
  const linkedIds = new Set(
    linked.filter((m) => m.status !== "archived").map((m) => m.id),
  );
  const publicRecords = store.list(id, false);
  const rejectedKnowledge = publicRecords
    .filter(
      (m) =>
        (m as unknown as { decision?: string }).decision === "rejected" &&
        words.some((w) =>
          (m.title + " " + m.summary).toLowerCase().includes(w),
        ),
    )
    .slice(0, 4)
    .map((m) => ({
      id: m.id,
      title: m.title,
      summary: m.summary.slice(0, 1000),
      status:
        "Rejected; never treat as an established event or fact, even if old accounts repeat it.",
    }));
  const pending = publicRecords
    .filter(
      (m) =>
        m.status === "proposed" &&
        !m.targetMemoryId &&
        words.some((w) =>
          (m.title + " " + m.summary).toLowerCase().includes(w),
        ),
    )
    .slice(0, 4)
    .map((m) => ({
      id: m.id,
      title: m.title,
      summary: m.summary.slice(0, 1500),
      knowledgeKind: m.knowledgeKind ?? "claim",
      status: "unreviewed proposal; not canon",
      source: m.source,
    }));
  return {
    knowledgePolicy:
      "Authoritative mechanics/map state outrank corrected/approved canon, which outranks individual event records, which outrank Daily Chronicles, which outrank conversation detail. Daily Chronicles are narrative accounts, never inventory or state ledgers. Corrected/approved canon takes precedence over old transcripts and Journal accounts. Claims, beliefs, rumors and theories are not facts. Pending proposals are unreviewed. Never expose GM-only records. Do not resolve an open mystery by inference.",
    currentSituation: {
      ...(row &&
      digest(JSON.parse(String(row.scene_ref))) === digest(sceneRef(s))
        ? JSON.parse(String(row.summary_json))
        : { scene: "No current narrative summary established." }),
      authoritative: ref(s),
      location: s.campaign.location,
      weather: s.campaign.weather,
      conditions: s.characters.map((c) => ({
        id: c.id,
        conditions: Object.fromEntries(
          Object.entries(c.sheet ?? {}).filter(([k]) => k.startsWith("cond-")),
        ),
      })),
    },
    memories,
    journal: entries.map((j) => ({
      ...j,
      knowledge: j.knowledge
        ? {
            ...j.knowledge,
            memoryIds: j.knowledge.memoryIds.filter((mid) =>
              linkedIds.has(mid),
            ),
          }
        : undefined,
    })),
    pendingMemories: pending,
    rejectedKnowledge,
  };
}
const base = {
  campaignId: z.string().uuid(),
  actorId: z.string(),
  runId: z.string().uuid(),
  operationId: z.string().uuid(),
};
export const knowledgeCommand = z.discriminatedUnion("operation", [
  z
    .object({
      ...base,
      operation: z.literal("memory-review"),
      id: z.string().uuid(),
      revision: z.number().int().positive(),
      action: z.enum([
        "approve",
        "reject",
        "archive",
        "edit",
        "lock",
        "restore",
      ]),
      reason: z.string().trim().min(1).max(1000),
      content: memoryContentSchema.optional(),
      locked: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      operation: z.literal("memory-create"),
      content: memoryContentSchema,
      reason: z.string().trim().min(1).max(1000),
    })
    .strict(),
  z
    .object({
      ...base,
      operation: z.literal("journal-save"),
      id: z.string().uuid().optional(),
      revision: z.number().int().positive().optional(),
      title: z.string().min(1).max(100),
      text: z.string().min(1).max(20000),
      visibility: z.enum(["Party Known", "GM Only"]),
      action: z.enum(["save", "archive", "restore"]),
      reason: z.string().trim().min(1).max(1000),
    })
    .strict(),
  z
    .object({
      ...base,
      operation: z.literal("journal-restore"),
      id: z.string().uuid(),
      revision: z.number().int().positive(),
      auditId: z.string().uuid(),
      reason: z.string().trim().min(1).max(1000),
    })
    .strict(),
]);
export function knowledgeView(
  repo: SqliteCampaignRepository,
  id: string,
  actor: string,
  p: CharacterPrincipal | null,
  file?: string,
) {
  const profile = requireProfile(repo, file);
  if (profile.campaignId !== id) throw Error("Wrong enrolled campaign.");
  requireCharacterAccess(p, id, actor);
  if (!knowledgeEnabled(repo, id)) return null;
  const gm = tableGM(repo, id, p).isTableGM,
    store = new SqliteMemoryRepository(repo),
    s = repo.get(id)!.session;
  return {
    isTableGM: gm,
    operationJournalIds: repo.db
      .prepare("SELECT id FROM phase7_completions WHERE campaign_id=?")
      .all(id)
      .map((r) => String(r.id))
      .filter((mid) =>
        (gm ? s.journal : publicJournal(s)).some((j) => j.id === mid),
      ),
    captureWarnings: gm
      ? repo.db
          .prepare(
            "SELECT id,packet_json FROM phase7_shared_batches WHERE campaign_id=? AND run_id=? ORDER BY rowid DESC LIMIT 8",
          )
          .all(id, testRun(repo, id)!.id)
          .flatMap((row) => {
            const packet = JSON.parse(String(row.packet_json));
            return packet.knowledgeCapture?.status === "failed" ||
              packet.knowledgeCapture?.status === "ignored" ||
              packet.knowledgeCapture?.evidenceRejected > 0 ||
              packet.providerDiagnostics?.knowledgeMetadataIgnored
              ? [
                  {
                    requestId: String(row.id),
                    status: packet.knowledgeCapture?.status ?? "ignored",
                  },
                ]
              : [];
          })
      : [],
    memories: store
      .list(id, gm)
      .filter((m) => gm || ["approved", "corrected"].includes(m.status)),
    journal: (gm
      ? s.journal
      : publicJournal(
          s,
          new Set(
            store
              .list(id, false)
              .filter((m) => ["approved", "corrected"].includes(m.status))
              .map((m) => m.id),
          ),
        )
    ).filter((j) => gm || j.knowledge?.review !== "archived"),
    situation: knowledgeContext(repo, id, "").currentSituation,
    audit: gm
      ? repo.db
          .prepare(
            "SELECT * FROM phase7_knowledge_audit WHERE campaign_id=? ORDER BY rowid DESC LIMIT 100",
          )
          .all(id)
      : [],
    memoryHistory: gm
      ? store
          .list(id, true)
          .slice(0, 20)
          .map((m) => ({
            id: m.id,
            history: store.history(id, m.id).slice(-10),
          }))
      : [],
  };
}
export function executeKnowledge(
  repo: SqliteCampaignRepository,
  raw: unknown,
  p: CharacterPrincipal | null,
  file?: string,
) {
  const c = knowledgeCommand.parse(raw);
  knowledgeView(repo, c.campaignId, c.actorId, p, file);
  assertRun(repo, c.campaignId, c.runId);
  if (
    !knowledgeEnabled(repo, c.campaignId) ||
    !tableGM(repo, c.campaignId, p).isTableGM
  )
    throw Error("Actual Table GM authorization is required.");
  const db = repo.db,
    fp = digest({ c, player: p!.playerId });
  db.exec("BEGIN IMMEDIATE");
  try {
    const old = db
      .prepare(
        "SELECT * FROM phase7_knowledge_commands WHERE campaign_id=? AND operation_id=?",
      )
      .get(c.campaignId, c.operationId);
    if (old) {
      if (old.fingerprint !== fp) throw Error("Operation ID reused.");
      db.exec("COMMIT");
      return JSON.parse(String(old.result_json));
    }
    const store = new SqliteMemoryRepository(repo);
    let result: unknown;
    if (c.operation === "memory-review") {
      const previous = store.get(c.campaignId, c.id, true);
      result = store.review(
        c.campaignId,
        c.id,
        c.revision,
        c.action,
        c.reason,
        c.content,
        c.locked,
      );
      audit(
        repo,
        c.campaignId,
        c.runId,
        c.id,
        "memory-review",
        null,
        result,
        p!.playerId,
        c.reason,
      );
      if (
        (["edit", "reject", "archive", "restore"].includes(c.action) ||
          (c.action === "approve" && !!previous?.targetMemoryId)) &&
        (previous?.visibility === "Party Known" ||
          (result as any)?.visibility === "Party Known")
      )
        db.prepare(
          "UPDATE phase7_situations SET summary_json=?,source_message_id=?,revision=revision+1,updated_at=? WHERE campaign_id=?",
        ).run(
          JSON.stringify({
            scene:
              "The scene summary needs refresh after a Table GM correction. Use current reviewed memories and authoritative campaign state.",
            objective: "",
            npcs: [],
            threats: [],
            decisions: [],
            discoveries: [],
          }),
          c.operationId,
          now(),
          c.campaignId,
        );
    } else if (c.operation === "memory-create") {
      const memory = store.propose(c.campaignId, c.content, null, null, {
        sourceType: "manual_entry",
        sourceId: null,
        sessionId: c.runId,
        excerpt: c.reason,
        origin: "GM-established",
        claimType: "event",
        visibility: c.content.visibility,
      });
      result = memory
        ? store.review(
            c.campaignId,
            memory.id,
            memory.revision,
            "approve",
            c.reason,
          )
        : null;
      audit(
        repo,
        c.campaignId,
        c.runId,
        (result as any)?.id ?? c.operationId,
        "memory-create",
        null,
        result,
        p!.playerId,
        c.reason,
      );
    } else {
      const s = structuredClone(repo.get(c.campaignId)!.session);
      let old = c.id ? s.journal.find((j) => j.id === c.id) : undefined;
      if (c.id && !old) throw Error("Journal entry not found.");
      if (old && c.revision !== (old.knowledge?.revision ?? 1))
        throw Error("Journal entry changed. Reload before editing.");
      const before = old ? structuredClone(old) : null;
      let entry: JournalEntry;
      if (c.operation === "journal-restore") {
        const a = db
          .prepare(
            "SELECT before_json FROM phase7_knowledge_audit WHERE id=? AND campaign_id=? AND entry_id=?",
          )
          .get(c.auditId, c.campaignId, c.id);
        if (!a?.before_json) throw Error("Restoration snapshot not found.");
        entry = JSON.parse(String(a.before_json));
        entry.id = c.id;
        if (!entry.knowledge && old?.knowledge)
          entry.knowledge = { ...old.knowledge, visibility: "Party Known" };
      } else
        entry = {
          id: old?.id ?? randomUUID(),
          title: c.title,
          text: c.text,
          knowledge: old?.knowledge
            ? {
                ...old.knowledge,
                visibility: c.visibility,
                review:
                  c.action === "archive"
                    ? "archived"
                    : c.action === "restore"
                      ? "confirmed"
                      : "corrected",
              }
            : journalKnowledgeSchema.parse({
                visibility: c.visibility,
                review: c.action === "archive" ? "archived" : "confirmed",
                ...(old
                  ? {
                      date: "Unknown (legacy)",
                      quarter: "",
                      hex: "",
                      location: "Unknown (legacy)",
                    }
                  : { ...ref(s), location: s.campaign.location }),
                characterIds: old ? [] : s.characters.map((ch) => ch.id),
                npcIds: [],
                decisions: [],
                discoveries: [],
                objectives: [],
                sourceMessageIds: [],
                memoryIds: [],
                runId: c.runId,
                turnId: c.operationId,
                revision: 1,
                createdAt: now(),
                origin: "Table GM",
              }),
        };
      if (
        entry.knowledge?.chronicle &&
        entry.knowledge.chronicleSource &&
        c.operation !== "journal-restore"
      )
        entry.knowledge.chronicleSource = {
          ...entry.knowledge.chronicleSource,
          currentTextHash: digest(entry.text),
          edited:
            entry.knowledge.chronicleSource.generatedTextHash !== digest(entry.text),
        };
      if (entry.knowledge) {
        entry.knowledge.revision = (old?.knowledge?.revision ?? 0) + 1;
        if (c.operation === "journal-restore")
          entry.knowledge.review = "corrected";
      }
      if (old) s.journal[s.journal.findIndex((j) => j.id === old.id)] = entry;
      else s.journal.push(entry);
      writeStationarySession(repo, c.campaignId, s);
      audit(
        repo,
        c.campaignId,
        c.runId,
        entry.id,
        c.operation,
        before,
        entry,
        p!.playerId,
        c.reason,
      );
      result = entry;
    }
    // Knowledge-only writes still advance the existing campaign revision for polling clients.
    db.prepare(
      "UPDATE campaigns SET revision=revision+1,updated_at=? WHERE id=?",
    ).run(now(), c.campaignId);
    db.prepare("INSERT INTO phase7_knowledge_commands VALUES (?,?,?,?)").run(
      c.campaignId,
      c.operationId,
      fp,
      JSON.stringify(result),
    );
    db.exec("COMMIT");
    return result;
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
}
