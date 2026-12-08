import { z } from 'zod';
export const talentAbilitySchema = z.enum(['forest-navigation', 'forest-forage', 'forest-hunt', 'forest-cold', 'words', 'treasure', 'nocturnal']);
export const talentContextSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('activity'), activity: z.enum(['Lead the Way', 'Forage', 'Hunt', 'Cold']) }).strict(),
    z.object({ kind: z.literal('convince'), npcId: z.string().max(100), statement: z.string().min(1).max(400) }).strict(),
    z.object({ kind: z.literal('supply'), locationId: z.string().uuid(), item: z.string().min(1).max(100) }).strict(),
    z.object({ kind: z.literal('stealth'), lighting: z.enum(['Dark', 'Dim', 'Bright']) }).strict()
]);
export const talentEffectSchema = z.object({ id: z.string().uuid(), ability: talentAbilitySchema, name: z.string().max(100), rank: z.number().int().min(1).max(3), cost: z.number().int().min(1).max(10), kind: z.enum(['automatic', 'added_successes']), addedSuccesses: z.number().int().min(0).max(10), action: z.string().max(100), context: z.string().max(1000), rollRevision: z.number().int().positive(), runId: z.string().uuid(), createdAt: z.string().datetime(), source: z.object({ documentId: z.string(), chunkId: z.string(), page: z.number(), title: z.string() }).strict() }).strict();
export type TalentEffect = z.infer<typeof talentEffectSchema>;
export type TalentAbility = z.infer<typeof talentAbilitySchema>;
export function effectiveRoll(card: {
    result: {
        successes: number;
    };
    talentEffects?: TalentEffect[];
}) { const effects = card.talentEffects ?? []; const added = effects.reduce((n, e) => n + e.addedSuccesses, 0), automatic = effects.some(e => e.kind === 'automatic'); return { rolledSuccesses: card.result.successes, addedSuccesses: added, successes: Math.max(automatic ? 1 : 0, card.result.successes + added), success: automatic || card.result.successes + added > 0, talents: effects }; }
