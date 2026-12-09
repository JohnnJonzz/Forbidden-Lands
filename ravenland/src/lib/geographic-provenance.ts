import { z } from 'zod';
export const minorFeatureKinds = ['creek', 'stream', 'clearing', 'animal-trail', 'fallen-tree', 'outcrop', 'distinctive-tree', 'erosion-channel', 'pool', 'spring', 'abandoned-camp', 'standing-stones'] as const;
// Narration can propose a minor feature, never assign itself an official origin.
export const minorFeatureProposalSchema = z.object({ kind: z.enum(minorFeatureKinds), extent: z.enum(['encountered', 'unlocated']), relative: z.string().max(180).optional(), referenceId: z.string().uuid().optional() }).strict();
export const geographicClaimSchema = z.object({ feature: z.string().min(2).max(160), source: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('mapped'), hex: z.string().max(50), field: z.enum(['terrain', 'routes', 'waterways', 'printedFeatures']), value: z.string().min(1).max(160) }).strict(),
        z.object({ kind: z.literal('npc'), npcId: z.string().min(1).max(160), messageId: z.string().uuid(), quote: z.string().min(5).max(500) }).strict()
    ]) }).strict();
const featureEvent = z.object({ messageId: z.string().uuid(), excerpt: z.string().min(1).max(500), date: z.string().max(160), quarter: z.string().max(30) }).strict();
export const geographicFeatureSchema = z.object({ kind: z.enum(minorFeatureKinds), origin: z.enum(['mapped', 'gm-created', 'rumored', 'campaign-established']), precision: z.enum(['hex', 'unlocated']), relative: z.string().max(180), mapReference: z.object({ hex: z.string().max(50), field: z.enum(['terrain', 'routes', 'waterways', 'printedFeatures']), value: z.string().max(160) }).strict().optional(), testimony: z.object({ npcId: z.string().max(160), messageId: z.string().uuid(), quote: z.string().max(500) }).strict().optional(), confirmation: featureEvent.optional(), introduction: featureEvent }).strict();
export type MinorFeatureProposal = z.infer<typeof minorFeatureProposalSchema>;
export type GeographicFeature = z.infer<typeof geographicFeatureSchema>;
// A terrain/road reference cannot be used as proof that an invented minor creek is mapped.
export function minorMapReferenceFits(kind: GeographicFeature['kind'], ref: {
    field: string;
    value: string;
}) {
    const pattern: Record<GeographicFeature['kind'], RegExp> = { creek: /\b(creek|stream|brook)\b/i, stream: /\b(stream|creek|brook)\b/i, clearing: /\bclearing\b/i, 'animal-trail': /\b(trail|path)\b/i, 'fallen-tree': /\b(tree|log)\b/i, outcrop: /\b(outcrop|rocks?|stone)\b/i, 'distinctive-tree': /\b(tree|pine|oak|birch|ash|elm)\b/i, 'erosion-channel': /\b(channel|gully)\b/i, pool: /\b(pool|pond)\b/i, spring: /\bspring\b/i, 'abandoned-camp': /\bcamp(?:site)?\b/i, 'standing-stones': /\bstones?\b/i };
    return ref.field !== 'terrain' && (ref.field !== 'routes' || kind === 'animal-trail') && pattern[kind].test(ref.value);
}
