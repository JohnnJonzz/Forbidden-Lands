import {z} from 'zod';
export const visualStampSchema=z.object({imageId:z.string().regex(/^[a-f0-9]{64}$/).optional(),kind:z.enum(['npc','location','terrain','scene']),subjectId:z.string().min(1).max(160),label:z.string().max(100),sceneKey:z.string().max(500),origin:z.enum(['automatic','manual'])}).strict();
export type VisualStamp=z.infer<typeof visualStampSchema>;
export const visualChoiceSchema=z.object({kind:z.enum(['npc','location','terrain']),subjectId:z.string().max(160).optional(),subjectName:z.string().max(100).optional(),imageId:z.string().regex(/^[a-f0-9]{64}$/),present:z.boolean().optional()}).strict();
export type VisualChoice=z.infer<typeof visualChoiceSchema>;
