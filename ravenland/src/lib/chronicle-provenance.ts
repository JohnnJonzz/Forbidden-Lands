import { z } from "zod";
export const chronicleProvenanceSchema = z
  .object({
    origin: z.enum([
      "manual",
      "controlled-provider",
      "openai",
      "legacy-unknown",
    ]),
    edited: z.boolean(),
    currentTextHash: z.string().regex(/^[a-f0-9]{64}$/),
    generationId: z.string().uuid().optional(),
    providerRequestId: z.string().max(160).nullable().optional(),
    generatedTextHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    contextHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();
export type ChronicleProvenance = z.infer<typeof chronicleProvenanceSchema>;
