import {simpleMode} from "./simple-mode";
import type { ChronicleProvenance } from "../../lib/chronicle-provenance";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { SqliteCampaignRepository } from "../sqlite";
import type { CharacterPrincipal } from "../character-access";
import { requireCharacterAccess } from "../character-access";
import { tableGM } from "../narrative/authority";
import { requireProfile } from "./profile";
import { assertRun, testRun } from "./test-runs";
import { digest } from "./roll-store";
import { knowledgeEnabled, publicJournal, knowledgeContext } from "./knowledge";
import { SqliteMemoryRepository } from "../ai/memory";
import { runSharedGM, type SharedNarrator } from "./shared-provider";
import { writeStationarySession } from "./completion";
import { displayDate } from "../../lib/calendar";
import { journalKnowledgeSchema } from "../../lib/campaign-knowledge";
import type { JournalEntry } from "../../lib/types";
export function chronicleEnabled(repo: SqliteCampaignRepository, id: string) {
  return (
    knowledgeEnabled(repo, id) &&
    !!repo.db
      .prepare("SELECT 1 FROM sqlite_master WHERE name='phase7_chronicles'")
      .get()
  );
}
type Draft = { title: string; text: string };
export type ChronicleState = {
  revision: number;
  draft: Draft | null;
  candidate: Draft | null;
  journalId: string | null;
  sourceIds: string[];
  memoryIds: string[];
  location: string;
  hex: string;
  quarters: string[];
  candidateSources?: {
    sourceIds: string[];
    memoryIds: string[];
    location: string;
    hex: string;
    quarters: string[];
  };
  journalRevision?: number;
  draftSource?: ChronicleProvenance;
  candidateSource?: ChronicleProvenance;
  candidateJournalRevision?: number;
};
const empty = (): ChronicleState => ({
  revision: 1,
  draft: null,
  candidate: null,
  journalId: null,
  sourceIds: [],
  memoryIds: [],
  location: "",
  hex: "",
  quarters: [],
});
function authorize(
  repo: SqliteCampaignRepository,
  id: string,
  actor: string,
  p: CharacterPrincipal | null,
  file?: string,
) {
  if (requireProfile(repo, file).campaignId !== id)
    throw Error("Wrong enrolled campaign.");
  requireCharacterAccess(p, id, actor);
  if (!tableGM(repo, id, p).isTableGM)
    throw Error("Only the assigned Table GM may review a Daily Chronicle.");
  if (!chronicleEnabled(repo, id))
    throw Error("Daily Chronicle requires explicit backup-verified adoption.");
}
function calendar(repo: SqliteCampaignRepository, id: string) {
  return repo.get(id)!.session.environment?.calendar;
}
function normalized(repo: SqliteCampaignRepository, id: string, date: string) {
  return displayDate(date, calendar(repo, id));
}
function rows(repo: SqliteCampaignRepository, id: string) {
  return repo.db
    .prepare(
      "SELECT date_key,state_json FROM phase7_chronicles WHERE campaign_id=?",
    )
    .all(id);
}
function keyFor(repo: SqliteCampaignRepository, id: string, date: string) {
  return String(
    rows(repo, id).find(
      (r) =>
        normalized(repo, id, String(r.date_key)) === normalized(repo, id, date),
    )?.date_key ?? normalized(repo, id, date),
  );
}
function read(
  repo: SqliteCampaignRepository,
  id: string,
  date: string,
): ChronicleState {
  const r = repo.db
    .prepare(
      "SELECT state_json FROM phase7_chronicles WHERE campaign_id=? AND date_key=?",
    )
    .get(id, date);
  return r ? JSON.parse(String(r.state_json)) : empty();
}
function put(
  repo: SqliteCampaignRepository,
  id: string,
  date: string,
  state: ChronicleState,
) {
  repo.db
    .prepare(
      "INSERT INTO phase7_chronicles VALUES (?,?,?) ON CONFLICT(campaign_id,date_key) DO UPDATE SET state_json=excluded.state_json",
    )
    .run(id, date, JSON.stringify(state));
}
// Only saved in-world references assign an event to a day. Real timestamps never infer it.
export function chronicleSources(
  repo: SqliteCampaignRepository,
  id: string,
  date: string,
) {
  const s = repo.get(id)!.session,
    match = (d: unknown) =>
      typeof d === "string" &&
      normalized(repo, id, d) === normalized(repo, id, date);
  const turns = new Map(
    repo.db
      .prepare("SELECT id,scene_json FROM phase7_gm_turns WHERE campaign_id=?")
      .all(id)
      .map((r) => [String(r.id), JSON.parse(String(r.scene_json))]),
  );
  const all = s.messages.flatMap((m) => {
    const ref = m.sceneContext ?? turns.get(m.aiRequestId ?? m.id);
    return ref &&
      match(ref.date) &&
      !/^Pending dice:/i.test(m.text) &&
      m.provider !== "application" &&
      m.provider !== "mock"
      ? [
          {
            id: m.id,
            role: m.role,
            author: m.author,
            text: m.text.slice(0, 850),
            quarter: ref.quarter,
            hex: ref.hex,
          },
        ]
      : [];
  });
  // Give every recorded quarter a fair share; a long Night cannot crowd out a short Evening.
  const order = ["Morning", "Day", "Evening", "Night"];
  const unique = [
    ...new Map(
      all.map((m) => [
        m.role +
          "|" +
          m.author +
          "|" +
          m.quarter +
          "|" +
          m.text.replace(/\s+/g, " ").trim(),
        m,
      ]),
    ).values(),
  ];
  const groups = order.map((q) => unique.filter((m) => m.quarter === q));
  const quota = Math.floor(
    72 / Math.max(1, groups.filter((g) => g.length).length),
  );
  const selected = new Set(
    groups.flatMap((g) =>
      g.length <= quota
        ? g
        : Array.from(
            { length: quota },
            (_, i) =>
              g[Math.floor((i * (g.length - 1)) / Math.max(1, quota - 1))],
          ),
    ),
  );
  for (const m of unique) if (selected.size < 72) selected.add(m);
  const messages = [...selected].sort(
    (a, b) =>
      order.indexOf(a.quarter) - order.indexOf(b.quarter) ||
      unique.indexOf(a) - unique.indexOf(b),
  );
  const journal = publicJournal(s)
    .filter(
      (j) => !j.knowledge?.chronicle && j.knowledge && match(j.knowledge.date),
    )
    .slice(-14)
    .map((j) => ({
      id: j.id,
      title: j.title,
      text: j.text.slice(0, 1600),
      knowledge: { ...j.knowledge, memoryIds: undefined },
    }));
  const completions = repo.db
    .prepare(
      "SELECT id,packet_json FROM phase7_completions WHERE campaign_id=? AND run_id=?",
    )
    .all(id, testRun(repo, id)!.id)
    .flatMap((r) => {
      const packet = JSON.parse(String(r.packet_json));
      return match(packet.from?.date)
        ? [
            {
              id: String(r.id),
              activityId: packet.activityId,
              from: packet.from,
              to: packet.to,
              location: packet.location,
              weather: packet.weather,
              characterChanges: (packet.characterChanges ?? []).map(
                (ch: any) => ({
                  id: ch.id,
                  name: ch.name,
                  before: Object.fromEntries(
                    Object.entries(ch.before ?? {}).filter(([k]) =>
                      /^(attr-|damage-|cond-|res-|wp|food|water)/.test(k),
                    ),
                  ),
                  after: Object.fromEntries(
                    Object.entries(ch.after ?? {}).filter(([k]) =>
                      /^(attr-|damage-|cond-|res-|wp|food|water)/.test(k),
                    ),
                  ),
                }),
              ),
            },
          ]
        : [];
    })
    .slice(-4);
  if (simpleMode(repo,id)) {
    for (const row of repo.db.prepare("SELECT id,before_json,after_json FROM phase72_audit WHERE campaign_id=? AND operation='advance' ORDER BY rowid").all(id)) {
      const from=JSON.parse(String(row.before_json)).campaign,to=JSON.parse(String(row.after_json)).campaign;
      if(match(from.date)) completions.push({id:String(row.id),activityId:null,from,to,location:from.location,weather:from.weather,characterChanges:[]});
    }
  }
  const movement = (s.journey?.log ?? [])
    .filter((e) => e.kind === "travel" && match(e.before.date))
    .slice(-20)
    .map((e) => ({
      id: e.id,
      from: e.before,
      to: e.after,
      summary: e.summary.slice(0, 500),
    }));
  const dayRecords = (s.dayTracker ?? [])
    .filter(
      (d) =>
        (d.status === undefined || d.status === "Completed") && match(d.date),
    )
    .slice(-4)
    .map((d) => ({
      id: d.id,
      date: d.date,
      quarter: d.quarter,
      from: d.from,
      endingHex: d.endingHex,
      narrative: d.narrative.slice(0, 1200),
    }));
  const currentId = repo.db
    .prepare(
      "SELECT current_activity_id FROM phase7_campaigns WHERE campaign_id=?",
    )
    .get(id)?.current_activity_id;
  const completedActivities = new Set(completions.map((c) => c.activityId));
  const activities = repo.db
    .prepare("SELECT id,state_json FROM phase7_activities WHERE campaign_id=?")
    .all(id)
    .map((row) => ({
      id: String(row.id),
      state: JSON.parse(String(row.state_json)),
    }))
    .filter(
      (a) =>
        match(a.state.clockRef?.date) &&
        (a.id === currentId || completedActivities.has(a.id)),
    )
    .slice(-4)
    .map((a) => ({
      id: a.id,
      clock: a.state.clockRef,
      committed: completedActivities.has(a.id),
      assignments: a.state.assignments.map((x: any) => ({
        characterId: x.characterId,
        characterName: s.characters.find((ch) => ch.id === x.characterId)?.name,
        activity: x.activity,
      })),
      status: completedActivities.has(a.id)
        ? "completed by authoritative receipt"
        : "current declared activities; not a completed quarter",
    }));
  const resourceEffects = repo.db
    .prepare(
      "SELECT character_id,resource,receipt_id,date,details FROM phase7_shared_consumption WHERE campaign_id=? AND run_id=?",
    )
    .all(id, testRun(repo, id)!.id)
    .filter((row) => match(String(row.date)))
    .map((row) => {
      const detail = JSON.parse(String(row.details));
      return {
        characterId: String(row.character_id),
        characterName: s.characters.find((ch) => ch.id === row.character_id)
          ?.name,
        resource: String(row.resource),
        date: normalized(repo, id, String(row.date)),
        receiptId: String(row.receipt_id),
        status: detail.status,
        before: detail.before ?? null,
        after: detail.after ?? null,
        source:
          detail.source ??
          (detail.before && detail.after
            ? "typed-resource-service"
            : "recorded-needs-decision"),
      };
    });
  const memory = new SqliteMemoryRepository(repo),
    relevant = knowledgeContext(
      repo,
      id,
      [...messages.map((m) => m.text), ...journal.map((j) => j.text)]
        .join(" ")
        .slice(0, 3000),
    ) as any;
  const linkedIds = new Set(
    s.journal
      .filter((j) => j.knowledge && match(j.knowledge.date))
      .flatMap((j) => j.knowledge!.memoryIds),
  );
  const canon = [
    ...new Map(
      [
        ...memory.list(id, false).filter((m) => linkedIds.has(m.id)),
        ...(relevant.memories ?? []),
      ].map((m) => [m.id, m]),
    ).values(),
  ]
    .filter((m) => ["approved", "corrected"].includes(m.status))
    .slice(0, 10)
    .map((m) => ({
      id: m.id,
      title: m.title,
      summary: m.summary.slice(0, 1500),
      status: m.status,
      knowledgeKind: m.knowledgeKind ?? "legacy_unclassified",
    }));
  const proposals = memory
    .list(id, false)
    .filter(
      (m) =>
        m.status === "proposed" &&
        !m.targetMemoryId &&
        (match(m.day) || linkedIds.has(m.id)),
    )
    .slice(0, 6)
    .map((m) => ({
      id: m.id,
      summary: m.summary.slice(0, 800),
      knowledgeKind: m.knowledgeKind,
      status: "unreviewed; not canon",
    }));
  const quarters = [
    ...new Set(
      [
        ...messages.map((m) => m.quarter),
        ...journal.map((j) => j.knowledge?.quarter),
        ...completions.map((c) => c.from?.quarter),
        ...activities.map((a) => a.clock.quarter),
        ...dayRecords.map((d) => d.quarter),
        ...movement.map((e) => e.from.quarter),
      ].filter(Boolean),
    ),
  ] as string[];
  return {
    selectedDate: normalized(repo, id, date),
    dayCompletion: {
      nightCommitted: completions.some((c) => c.from?.quarter === "Night"),
      currentClock: {
        date: s.campaign.date,
        quarter: s.campaign.quarter,
        hex: s.campaign.hex,
      },
      accountStatus: completions.some((c) => c.from?.quarter === "Night")
        ? "recorded day includes a committed Night transition"
        : "events recorded so far; Night completion is not established",
    },
    messages,
    activities,
    resourceEffects,
    currentConditions: match(s.campaign.date)
      ? s.characters.map((ch) => ({
          characterId: ch.id,
          name: ch.name,
          conditions: Object.fromEntries(
            Object.entries(ch.sheet ?? {}).filter(([key]) =>
              key.startsWith("cond-"),
            ),
          ),
        }))
      : undefined,
    eventsByQuarter: order
      .map((quarter) => ({
        quarter,
        messageIds: messages
          .filter((m) => m.quarter === quarter)
          .map((m) => m.id),
        journalIds: journal
          .filter((j) => j.knowledge?.quarter === quarter)
          .map((j) => j.id),
        activityIds: activities
          .filter((a) => a.clock.quarter === quarter)
          .map((a) => a.id),
        completionIds: completions
          .filter((c) => c.from.quarter === quarter)
          .map((c) => c.id),
      }))
      .filter(
        (q) =>
          q.messageIds.length ||
          q.journalIds.length ||
          q.completionIds.length ||
          q.activityIds.length,
      ),
    journal,
    completions,
    movement,
    dayRecords,
    canon,
    proposals,
    rejectedKnowledge: relevant.rejectedKnowledge ?? [],
    quarters,
    partialDay: !["Morning", "Day", "Evening", "Night"].every((q) =>
      quarters.includes(q),
    ),
    omittedMessages: Math.max(0, all.length - messages.length),
    undatedMessages: s.messages.filter(
      (m) => !m.sceneContext && !turns.has(m.aiRequestId ?? m.id),
    ).length,
    sourceIds: [
      ...messages.map((m) => m.id),
      ...journal.map((j) => j.id),
      ...movement.map((e) => e.id),
      ...dayRecords.map((e) => e.id),
      ...activities.map((a) => a.id),
    ],
    memoryIds: canon.map((m) => m.id),
    location: journal.at(-1)?.knowledge?.location ?? messages.at(-1)?.hex ?? "",
    hex: messages.at(-1)?.hex ?? journal.at(-1)?.knowledge?.hex ?? "",
  };
}
export function chronicleView(
  repo: SqliteCampaignRepository,
  id: string,
  actor: string,
  p: CharacterPrincipal | null,
  date?: string,
  file?: string,
) {
  authorize(repo, id, actor, p, file);
  const s = repo.get(id)!.session,
    key = keyFor(repo, id, date ?? s.campaign.date),
    state = read(repo, id, key),
    known = new Set<string>([
      s.campaign.date,
      ...rows(repo, id).map((r) => String(r.date_key)),
      ...(s.dayTracker ?? []).map((d) => d.date),
      ...(s.journey?.log ?? [])
        .filter((e) => e.kind === "travel")
        .map((e) => e.before.date),
      ...repo.db
        .prepare(
          "SELECT packet_json FROM phase7_completions WHERE campaign_id=?",
        )
        .all(id)
        .map((r) => JSON.parse(String(r.packet_json)).from?.date),
      ...s.messages.flatMap((m) =>
        m.sceneContext ? [m.sceneContext.date] : [],
      ),
      ...s.journal.flatMap((j) => (j.knowledge ? [j.knowledge.date] : [])),
      ...repo.db
        .prepare("SELECT scene_json FROM phase7_gm_turns WHERE campaign_id=?")
        .all(id)
        .map((r) => JSON.parse(String(r.scene_json)).date),
    ]);
  const lastGeneration = repo.db
    .prepare(
      "SELECT status,lease_until,result_json FROM phase7_chronicle_generations WHERE campaign_id=? AND date_key=? ORDER BY rowid DESC LIMIT 1",
    )
    .get(id, key);
  const generationError =
    lastGeneration?.status === "processing" &&
    Number(lastGeneration.lease_until) < Date.now()
      ? "Generation was interrupted; your previous draft is preserved. Regenerate explicitly."
      : lastGeneration?.result_json
        ? (JSON.parse(String(lastGeneration.result_json)).error ?? null)
        : null;
  const saved = state.journalId
    ? (s.journal.find((j) => j.id === state.journalId) ?? null)
    : null;
  return {
    generationError,
    date: key,
    dateLabel: normalized(repo, id, key),
    dates: [...known]
      .filter((d) => d && d !== "Unknown (legacy)")
      .map((d) => normalized(repo, id, d))
      .filter((d, i, a) => a.indexOf(d) === i),
    state,
    saved,
    generating: !!repo.db
      .prepare(
        "SELECT 1 FROM phase7_chronicle_generations WHERE campaign_id=? AND date_key=? AND status='processing' AND lease_until>?",
      )
      .get(id, key, Date.now()),
    currentDate: s.campaign.date,
    currentQuarter: s.campaign.quarter,
  };
}
const commandSchema = z
  .object({
    campaignId: z.string().uuid(),
    actorId: z.string(),
    runId: z.string().uuid(),
    operationId: z.string().uuid(),
    date: z.string().min(1).max(160),
    revision: z.number().int().positive(),
    operation: z.enum(["generate", "edit", "accept-replacement", "save"]),
    useCandidate: z.boolean().optional(),
    title: z.string().trim().min(1).max(100).optional(),
    text: z.string().trim().min(1).max(12000).optional(),
  })
  .strict();
export async function executeChronicle(
  repo: SqliteCampaignRepository,
  raw: unknown,
  p: CharacterPrincipal | null,
  file?: string,
  narrator?: SharedNarrator,
) {
  const c = commandSchema.parse(raw);
  authorize(repo, c.campaignId, c.actorId, p, file);
  assertRun(repo, c.campaignId, c.runId);
  const id = c.campaignId,
    date = keyFor(repo, id, c.date),
    db = repo.db,
    fp = digest({ c, player: p!.playerId });
  const prior = db
    .prepare(
      "SELECT fingerprint,result_json FROM phase7_knowledge_commands WHERE campaign_id=? AND operation_id=?",
    )
    .get(id, c.operationId);
  if (prior) {
    if (prior.fingerprint !== fp) throw Error("Operation ID reused.");
    return JSON.parse(String(prior.result_json));
  }
  const state = read(repo, id, date);
  if (state.revision !== c.revision)
    throw Error("Chronicle changed. Reload before editing.");
  if (c.operation === "generate") {
    const sources = chronicleSources(repo, id, date);
    if (!sources.sourceIds.length && !sources.completions.length)
      throw Error(
        "No dated records exist for this day. Undated history cannot be assigned by real-world timestamps.",
      );
    db.exec("BEGIN IMMEDIATE");
    try {
      const old = db
        .prepare(
          "SELECT * FROM phase7_chronicle_generations WHERE campaign_id=? AND operation_id=?",
        )
        .get(id, c.operationId);
      if (old) {
        if (old.fingerprint !== fp) throw Error("Operation ID reused.");
        if (
          old.status === "processing" &&
          Number(old.lease_until) < Date.now()
        ) {
          const interrupted = {
            status: "interrupted",
            error:
              "Generation was interrupted. Your existing draft is preserved. Regenerate explicitly.",
          };
          db.prepare(
            "UPDATE phase7_chronicle_generations SET status='interrupted',result_json=? WHERE campaign_id=? AND operation_id=?",
          ).run(JSON.stringify(interrupted), id, c.operationId);
          db.exec("COMMIT");
          return interrupted;
        }
        db.exec("COMMIT");
        return old.result_json
          ? JSON.parse(String(old.result_json))
          : {
              status: "processing",
              message:
                "Generation is already processing; refresh to recover the draft. No new request was made.",
            };
      }
      db.prepare(
        "UPDATE phase7_chronicle_generations SET status='interrupted',result_json=? WHERE campaign_id=? AND status='processing' AND lease_until<?",
      ).run(
        JSON.stringify({
          status: "interrupted",
          error:
            "Generation was interrupted. The prior draft is preserved; regenerate explicitly.",
        }),
        id,
        Date.now(),
      );
      if (
        db
          .prepare(
            "SELECT 1 FROM phase7_chronicle_generations WHERE campaign_id=? AND date_key=? AND status='processing'",
          )
          .get(id, date)
      )
        throw Error(
          "This day already has a generation in progress. Refresh to recover it.",
        );
      db.prepare(
        "INSERT INTO phase7_chronicle_generations VALUES (?,?,?,?,?,?,NULL)",
      ).run(id, c.operationId, date, fp, "processing", Date.now() + 150000);
      db.exec("COMMIT");
    } catch (e) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw e;
    }
    const context = {
      purpose: "daily_chronicle",
      knowledgeCaptureEnabled: false,
      ...sources,
      policy:
        'Write a Daily Chronicle ONLY for selectedDate, from the dated saved records. 150–350 words for an eventful day; shorter for a quiet or partial day. Cover all recorded quarters chronologically, using eventsByQuarter, not only the most recent watch. Prefer concrete camp difficulties, foraging, decisions, discoveries and peaceful character moments. A graceful fantasy adventure account, not a transcript, dice log or checklist. Mention peaceful character details such as carving only if recorded. Do not invent absent quarters. Corrected/approved canon and authoritative mechanical records outrank event accounts; events outrank summaries and old prose. Preserve claims, beliefs and unresolved questions; rejected records are not facts. No new threats, magical properties, inventory grants or equipment abilities. Return JSON {text:"narrative account"}, no rolls or knowledge. This is a reviewable account of events recorded so far. Never claim Night or a condition recovery completed unless an authoritative completion receipt proves it. Do not repeat unsupported mechanical-success claims from old dialogue or generic closing questions.',
    };
    const observedJournalRevision = state.journalId
      ? (repo.get(id)!.session.journal.find((j) => j.id === state.journalId)
          ?.knowledge?.revision ?? 1)
      : undefined;
    const generated = await runSharedGM(context, c.operationId, narrator);
    db.exec("BEGIN IMMEDIATE");
    try {
      assertRun(repo, id, c.runId);
      const lease = db
        .prepare(
          "SELECT status,lease_until FROM phase7_chronicle_generations WHERE campaign_id=? AND operation_id=?",
        )
        .get(id, c.operationId);
      if (
        lease?.status !== "processing" ||
        Number(lease.lease_until) < Date.now()
      )
        throw Error("Generation interrupted; the late draft was not accepted.");
      const latest = read(repo, id, date);
      let result: any;
      if (generated.error)
        result = {
          status: "provider_error",
          error: generated.error.message,
          diagnostics: generated.diagnostics,
        };
      else if (latest.revision !== c.revision)
        result = {
          status: "conflict",
          error:
            "The draft changed while generating. Your existing draft was preserved.",
          diagnostics: generated.diagnostics,
        };
      else {
        const draft = {
          title: "A Day in the Ravenlands",
          text: generated.reply!.text,
        };
        const provenance: ChronicleProvenance = {
          origin:
            generated.diagnostics.provider === "controlled" ||
            process.env.RAVENLAND_CONTROLLED_PROVIDER === "1"
              ? "controlled-provider"
              : "openai",
          edited: false,
          generationId: c.operationId,
          providerRequestId: generated.diagnostics.providerRequestId,
          generatedTextHash: digest(draft.text),
          currentTextHash: digest(draft.text),
          contextHash: digest(context),
        };
        const metadata = {
          sourceIds: sources.sourceIds,
          memoryIds: sources.memoryIds,
          location: sources.location,
          hex: sources.hex,
          quarters: sources.quarters,
        };
        if (latest.draft) {
          latest.candidate = draft;
          latest.candidateSource = provenance;
          latest.candidateJournalRevision = observedJournalRevision;
          latest.candidateSources = metadata;
        } else {
          latest.draft = draft;
          latest.draftSource = provenance;
          if (observedJournalRevision !== undefined)
            latest.journalRevision = observedJournalRevision;
          Object.assign(latest, metadata);
        }
        latest.revision++;
        put(repo, id, date, latest);
        result = {
          status: latest.candidate ? "replacement_pending" : "draft",
          diagnostics: generated.diagnostics,
          provenance,
        };
      }
      db.prepare(
        "UPDATE phase7_chronicle_generations SET status=?,result_json=? WHERE campaign_id=? AND operation_id=?",
      ).run(result.status, JSON.stringify(result), id, c.operationId);
      db.prepare("INSERT INTO phase7_knowledge_commands VALUES (?,?,?,?)").run(
        id,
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
  db.exec("BEGIN IMMEDIATE");
  try {
    // Recheck receipts under the write lock for cross-process same-ID retries.
    const replay = db
      .prepare(
        "SELECT fingerprint,result_json FROM phase7_knowledge_commands WHERE campaign_id=? AND operation_id=?",
      )
      .get(id, c.operationId);
    if (replay) {
      if (replay.fingerprint !== fp) throw Error("Operation ID reused.");
      db.exec("COMMIT");
      return JSON.parse(String(replay.result_json));
    }
    // Compare inside the write transaction; a second GM cannot save over the first.
    const latest = read(repo, id, date);
    if (latest.revision !== c.revision)
      throw Error("Chronicle changed. Reload before editing.");
    const before = structuredClone(latest);
    if (c.operation === "accept-replacement" || c.useCandidate) {
      if (!latest.candidate) throw Error("No replacement draft.");
      latest.draft = latest.candidate;
      latest.draftSource = latest.candidateSource;
      latest.journalRevision =
        latest.candidateJournalRevision ?? latest.journalRevision;
      delete latest.candidateJournalRevision;
      latest.candidate = null;
      delete latest.candidateSource;
      Object.assign(latest, latest.candidateSources ?? {});
      delete latest.candidateSources;
    }
    if (c.operation === "edit") {
      if (!c.text || !c.title) throw Error("Title and text required.");
      latest.draft = { title: c.title, text: c.text };
      latest.draftSource = latest.draftSource
        ? {
            ...latest.draftSource,
            currentTextHash: digest(c.text),
            edited: latest.draftSource.generatedTextHash !== digest(c.text),
          }
        : { origin: "manual", edited: false, currentTextHash: digest(c.text) };
      if (latest.journalId)
        latest.journalRevision =
          repo.get(id)!.session.journal.find((j) => j.id === latest.journalId)
            ?.knowledge?.revision ?? 1;
    } else if (c.operation === "save") {
      if (!latest.draft) throw Error("Generate or edit a draft before saving.");
      const s = structuredClone(repo.get(id)!.session),
        old = latest.journalId
          ? s.journal.find((j) => j.id === latest.journalId)
          : undefined;
      if (latest.journalId && !old)
        throw Error(
          "Saved Journal account is missing; review history before saving.",
        );
      const priorJournal = old ? structuredClone(old) : null;
      // Existing Journal corrections are authoritative; do not overwrite them through a stale draft.
      if (
        old &&
        (old.knowledge?.revision ?? 1) !== (latest.journalRevision ?? 1)
      )
        throw Error(
          "The saved Chronicle was corrected through Journal. Review it there before replacing it.",
        );
      if (
        old &&
        (digest({ title: old.title, text: old.text }) !==
          digest(latest.draft) ||
          digest(old.knowledge?.chronicleSource ?? null) !==
            digest(latest.draftSource ?? null))
      ) {
        old.title = latest.draft.title;
        old.text = latest.draft.text;
        old.knowledge = {
          ...old.knowledge!,
          review: "corrected",
          chronicleSource: latest.draftSource ?? {
            origin: "legacy-unknown",
            edited: false,
            currentTextHash: digest(latest.draft.text),
          },
          revision: old.knowledge!.revision + 1,
        };
        latest.journalRevision = old.knowledge.revision;
        writeStationarySession(repo, id, s);
      }
      if (!old) {
        const journalId = randomUUID(),
          entry: JournalEntry = {
            id: journalId,
            title: latest.draft.title,
            text: latest.draft.text,
            knowledge: journalKnowledgeSchema.parse({
              chronicle: "daily",
              chronicleSource: latest.draftSource ?? {
                origin: "legacy-unknown",
                edited: false,
                currentTextHash: digest(latest.draft.text),
              },
              visibility: "Party Known",
              review: "confirmed",
              date,
              quarter: "Night",
              hex: latest.hex,
              location: latest.location,
              characterIds: s.characters.map((ch) => ch.id),
              npcIds: [],
              decisions: [],
              discoveries: [],
              objectives: [],
              sourceMessageIds: latest.sourceIds
                .filter((mid) => s.messages.some((m) => m.id === mid))
                .slice(0, 6),
              memoryIds: latest.memoryIds.slice(0, 6),
              runId: c.runId,
              turnId: c.operationId,
              revision: 1,
              createdAt: new Date().toISOString(),
              origin: "Table GM",
            }),
          };
        s.journal.push(entry);
        writeStationarySession(repo, id, s);
        latest.journalId = journalId;
        latest.journalRevision = 1;
      }
      const savedEntry = s.journal.find((j) => j.id === latest.journalId)!;
      db.prepare(
        "INSERT INTO phase7_knowledge_audit VALUES (?,?,?,?,?,?,?,?,?,?)",
      ).run(
        randomUUID(),
        id,
        c.runId,
        savedEntry.id,
        "journal-chronicle-save",
        priorJournal ? JSON.stringify(priorJournal) : null,
        JSON.stringify(savedEntry),
        p!.playerId,
        "Explicit Table GM saved Daily Chronicle",
        new Date().toISOString(),
      );
    }
    latest.revision++;
    put(repo, id, date, latest);
    const result = {
      status: c.operation === "save" ? "saved" : "draft",
      journalId: latest.journalId,
    };
    db.prepare(
      "INSERT INTO phase7_knowledge_audit VALUES (?,?,?,?,?,?,?,?,?,?)",
    ).run(
      randomUUID(),
      id,
      c.runId,
      "chronicle:" + date,
      "chronicle-" + c.operation,
      JSON.stringify(before),
      JSON.stringify(latest),
      p!.playerId,
      "Explicit Table GM Daily Chronicle " + c.operation,
      new Date().toISOString(),
    );
    db.prepare("INSERT INTO phase7_knowledge_commands VALUES (?,?,?,?)").run(
      id,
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
