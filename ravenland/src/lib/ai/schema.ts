import {geographicFeatureSchema} from '../geographic-provenance';
import { workflowActionSchema } from "../journey/workflow";
import { logisticsActionSchema } from "../logistics-schema";
import {
  narrativeConsequenceSchema,
  worldActionSchema,
} from "../consequences/schema";
import { actionInterpretationSchema } from "../combat/action-intents";
import type { SourceCitation } from "../sourcebooks/schema";
import { z } from "zod";
import { memoryCategories } from "../memory-taxonomy";
export { memoryCategories } from "../memory-taxonomy";
export const visibilities = [
  "Party Known",
  "Character Specific",
  "GM Only",
] as const;
export const memoryStatuses = [
  "proposed",
  "approved",
  "corrected",
  "archived",
] as const;
export const memoryContentSchema = z
  .object({
    geography: geographicFeatureSchema.optional(),
    knowledgeKind: z
      .enum(["fact", "claim", "belief", "rumor", "theory", "secret"])
      .optional(),
    category: z.enum(memoryCategories),
    title: z.string().trim().min(1).max(160),
    summary: z.string().trim().min(1).max(4000),
    characterIds: z.array(z.string().min(1).max(100)).max(20),
    npcIds: z.array(z.string().min(1).max(100)).max(20),
    hexIds: z.array(z.string().min(1).max(50)).max(20),
    faction: z.string().max(200),
    quest: z.string().max(200),
    visibility: z.enum(visibilities),
    importance: z.number().int().min(1).max(5),
    storyState: z.enum(["active", "resolved", "historical"]),
  })
  .strict();
export type MemoryContent = z.infer<typeof memoryContentSchema>;
export interface MemoryProvenance {
  sourceType:
    | "chat"
    | "manual_entry"
    | "session_recap"
    | "journal"
    | "memory"
    | "campaign_record";
  sourceId: string | null;
  sessionId: string;
  excerpt: string;
  origin:
    | "GM-established"
    | "Player-established"
    | "AI-generated"
    | "Application-maintained";
  claimType: "event" | "statement" | "development" | "historical_recall";
  visibility: MemoryContent["visibility"];
  acceptedByMessageId?: string;
  generatedBy?: string;
  correctedByGM?: boolean;
}
export interface CanonWarning {
  memoryId: string;
  memoryTitle: string;
  kind: "possible_contradiction" | "possible_development";
  reason: string;
}
export interface Memory extends MemoryContent {
  id: string;
  campaignId: string;
  day: string;
  quarter: string;
  source: {
    kind: "chat" | "journal" | "request" | "memory" | "record";
    id: string;
  } | null;
  provenance?: MemoryProvenance;
  canonWarnings?: CanonWarning[];
  status: (typeof memoryStatuses)[number];
  locked: boolean;
  revision: number;
  targetMemoryId: string | null;
  createdAt: string;
  updatedAt: string;
}
export const aiSettingsSchema = z
  .object({
    style: z.enum(["Concise", "Balanced", "Descriptive"]),
    autonomy: z.enum(["Guided", "Autonomous Narrative"]),
  })
  .strict();
export type AISettings = z.infer<typeof aiSettingsSchema>;
// All structured-output properties are required; nullable values mean no action.
const quarterActionSchema = z
  .object({
    type: z.enum([
      "request_quarter_day",
      "ask_quarter_question",
      "narrate_quarter_day",
      "propose_quarter_resolution",
      "coordinate_quarter",
    ]),
    entryId: z.string().nullable(),
    text: z.string().max(5000),
    resolution: z
      .object({
        endingHex: z.string().max(50),
        quarterDays: z.literal(1),
        nextWeather: z.string().max(300),
        adjudication: z.string().max(5000),
        narrative: z.string().max(5000),
      })
      .strict()
      .nullable(),
  })
  .strict();
export const aiActionSchema = z.union([
  workflowActionSchema,
  logisticsActionSchema,
  quarterActionSchema,
  z
    .object({
      type: z.literal("propose_consequence"),
      entryId: z.null(),
      text: z.string().max(5000),
      resolution: z.null(),
      consequence: narrativeConsequenceSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("propose_world_action"),
      entryId: z.null(),
      text: z.string().max(5000),
      resolution: z.null(),
      world: worldActionSchema,
    })
    .strict(),
]);
export const proposalEvidenceSchema = z
  .object({
    sourceType: z.enum(["chat", "journal", "memory", "campaign_record"]),
    sourceId: z.string().min(1).max(160),
    excerpt: z.string().min(1).max(600),
    claimType: z.enum([
      "event",
      "statement",
      "development",
      "historical_recall",
    ]),
    acceptedByMessageId: z.string().nullable(),
  })
  .strict();
export type ProposalEvidence = z.infer<typeof proposalEvidenceSchema>;
export const gmOutputSchema = z
  .object({
    narration: z.string().min(1).max(18000),
    memoryProposals: z
      .array(
        memoryContentSchema
          .omit({ knowledgeKind: true, geography:true })
          .extend({
            targetMemoryId: z.string().nullable(),
            evidence: proposalEvidenceSchema.nullable(),
          })
          .strict(),
      )
      .max(6),
    actions: z.array(aiActionSchema).max(4),
    selectedImageId: z.string().nullable(),
  })
  .strict();
export type GMOutput = z.infer<typeof gmOutputSchema>;
export const gmTurnSchema = z
  .object({
    campaignRevision: z.number().int().positive().optional(),
    campaignId: z.string().uuid(),
    requestId: z.string().uuid(),
    kind: z.enum(["chat", "quarter", "recap", "roll"]),
    action: z.string().trim().max(3000).default(""),
    characterId: z.string().max(100).default(""),
    entryId: z.string().uuid().optional(),
    rollId: z.string().uuid().optional(),
    rollFingerprint: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    combatIntent: actionInterpretationSchema.optional(),
  })
  .strict()
  .refine(
    (v) => !v.combatIntent || v.kind === "chat",
    "Typed combat intentions are chat actions only",
  )
  .refine(
    (v) => v.kind !== "chat" || (!!v.action && !!v.characterId),
    "Choose a character and enter an action",
  )
  .refine(
    (v) => v.kind !== "quarter" || !!v.entryId,
    "Quarter-day entry required",
  )
  .refine(
    (v) =>
      v.kind !== "roll" ||
      (!!v.rollId && !!v.rollFingerprint && !!v.characterId),
    "A saved roll, fingerprint and rolling character are required",
  )
  .refine(
    (v) => v.kind !== "roll" || !v.entryId,
    "Dice attachments cannot reference a quarter-day activity",
  );
export type GMTurn = z.infer<typeof gmTurnSchema>;
export interface AIReply {
  preparation?: import("../rules/action-preparation").PreparedAction;
  sources?: SourceCitation[];
  retrieval?: { used: boolean; chunks: number; estimatedTokens: number };
  requestId: string;
  provider: "openai" | "mock" | "application";
  narration: string;
  actions: GMOutput["actions"];
  selectedImageId: string | null;
  partyProposals: number;
  recapId?: string;
  replayed?: boolean;
}
export type GMStreamEvent =
  | { type: "text"; text: string }
  | { type: "done"; reply: AIReply }
  | { type: "error"; error: string; code: string; requestId?: string };
