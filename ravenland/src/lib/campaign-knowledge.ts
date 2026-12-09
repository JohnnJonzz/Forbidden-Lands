import {minorFeatureProposalSchema,geographicClaimSchema} from './geographic-provenance';
import {chronicleProvenanceSchema} from "./chronicle-provenance";
import { z } from "zod";
import { memoryCategories, knowledgeKinds } from "./memory-taxonomy";
export { knowledgeKinds } from "./memory-taxonomy";

export const evidenceSchema = z
  .object({
    source: z.enum(["reply", "player"]),
    excerpt: z.string().min(10).max(500),
  })
  .strict();
export const significanceSchema = z.enum([
  "discovery",
  "clue",
  "decision",
  "relationship",
  "quest",
  "significant_event",
]);
export const captureSchema = z
  .object({
    geographyClaims:z.array(geographicClaimSchema).max(4).optional(),
    memories: z
      .array(
        z
          .object({
            geography:minorFeatureProposalSchema.optional(),
            title: z.string().min(1).max(160),
            summary: z.string().min(1).max(4000),
            category: z.enum(memoryCategories),
            knowledgeKind: z.enum(knowledgeKinds),
            importance: z.number().int().min(3).max(5),
            characterIds: z.array(z.string()).max(20),
            npcIds: z.array(z.string().max(100)).max(12),
            significance: significanceSchema,
            evidence: evidenceSchema,
          })
          .strict(),
      )
      .max(3)
      .default([]),
    journal: z
      .object({
        title: z.string().min(1).max(100),
        text: z.string().min(1).max(3000),
        significance: significanceSchema,
        visibility: z.enum(["Party Known", "GM Only"]),
        npcIds: z.array(z.string().max(100)).max(12),
        decisions: z.array(z.string().max(300)).max(6),
        discoveries: z.array(z.string().max(300)).max(6),
        objectives: z.array(z.string().max(300)).max(6),
        evidence: evidenceSchema,
      })
      .strict()
      .optional(),
    situation: z
      .object({
        scene: z.string().max(1500),
        objective: z.string().max(500),
        npcs: z.array(z.string().max(150)).max(8),
        threats: z.array(z.string().max(300)).max(6),
        decisions: z.array(z.string().max(300)).max(6),
        discoveries: z.array(z.string().max(300)).max(6),
      })
      .strict()
      .optional(),
  })
  .strict();
export type KnowledgeCapture = z.infer<typeof captureSchema>;
export const journalKnowledgeSchema = z
  .object({
    chronicle: z.literal("daily").optional(),
    chronicleSource:chronicleProvenanceSchema.optional(),
    visibility: z.enum(["Party Known", "GM Only"]),
    review: z.enum(["unreviewed", "confirmed", "corrected", "archived"]),
    date: z.string().max(160),
    quarter: z.string().max(30),
    hex: z.string().max(50),
    location: z.string().max(300),
    characterIds: z.array(z.string()).max(20),
    npcIds: z.array(z.string().max(100)).max(12),
    decisions: z.array(z.string().max(300)).max(6),
    discoveries: z.array(z.string().max(300)).max(6),
    objectives: z.array(z.string().max(300)).max(6),
    sourceMessageIds: z.array(z.string().uuid()).max(6),
    memoryIds: z.array(z.string().uuid()).max(6),
    runId: z.string().uuid(),
    turnId: z.string().uuid(),
    revision: z.number().int().positive(),
    createdAt: z.string().datetime(),
    origin: z.enum(["AI-generated", "Table GM"]),
  })
  .strict();
export type JournalKnowledge = z.infer<typeof journalKnowledgeSchema>;
