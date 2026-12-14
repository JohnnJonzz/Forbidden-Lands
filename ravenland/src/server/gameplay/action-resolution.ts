import { encounterProcedure } from './encounters/procedure';
import { type CharacterPrincipal, mayReadCharacter } from '../character-access';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import type { SqliteCampaignRepository } from '../sqlite';
import { combatPages, citation } from '../combat/sources';
import { standardSkill } from '../../lib/rules/character-registry';
import { writeStationarySession } from './completion';
import { sheetFor } from '../../lib/character-sheet';
import { activeEncounter, escapeProjection } from './encounters/continuity';
import { saveEncounter } from './encounters/store';
import type { PendingDice } from '../../lib/dice/schema';
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
export const actionRulingSchema = z.discriminatedUnion('kind', [
    z.object({
        kind: z.literal('adaptive'), characterId: z.string(), forSkill: z.string(), useSkill: z.string(), reason: z.string().min(10).max(600), excerpt: z.string().min(10).max(700)
    }).strict(),
    z.object({
        kind: z.literal('modifier'), characterId: z.string(), helperId: z.string().optional(), item: z.string().optional(), forSkill: z.string(), classification: z.enum([
            'published-assistance', 'gm-discretion'
        ]), dice: z.literal('skill'), value: z.number().int().min(-3).max(3), reason: z.string().min(10).max(600), excerpt: z.string().min(10).max(700)
    }).strict()
]);
export type ActionRuling = z.infer<typeof actionRulingSchema> & {
    id: string;
    date: string;
    quarter: string;
    createdAt: string;
    inputHash: string;
    cost: number;
    source: ReturnType<typeof citation> | null;
    rollId?: string;
};
export function actorReadiness(ch: any) {
    const sheet = sheetFor(ch) as Record<string, any>, attributes = Object.fromEntries([
        'strength', 'agility', 'wits', 'empathy'
    ].map(key => {
        const raw = Object.hasOwn(sheet, 'attr-' + key) ? sheet['attr-' + key] : ch[key];
        return [
            key, raw !== '' && raw !== null && raw !== undefined && Number.isInteger(Number(raw)) && Number(raw) >= 0 ? Number(raw) : null
        ];
    }));
    const unknown = Object.entries(attributes).filter(([, v]) => v === null).map(([k]) => k), broken = Object.entries(attributes).filter(([, v]) => v === 0).map(([k]) => k);
    return {
        attributes, unknownAttributes: unknown, brokenAttributes: broken, known: !unknown.length, unrestricted: !unknown.length && !broken.length, willpower: sheet.willpower !== '' && sheet.willpower != null && Number.isInteger(Number(sheet.willpower)) && Number(sheet.willpower) >= 0 ? Number(sheet.willpower) : null
    };
}
export function actionRuleEvidence(repo: SqliteCampaignRepository, id: string) {
    const pages = combatPages(repo, id, 'handbook'), clean = (s: string) => s.replace(/-\s*\n\s*/g, '').replace(/\s+/g, ' '), all = pages.map(p => clean(p.text)).join(' ');
    function bounded(start: string, end: string) {
        const a = all.indexOf(start), b = a < 0 ? -1 : all.indexOf(end, a + start.length);
        return a < 0 || b < 0 || b - a > 2000 ? null : all.slice(a, b + end.length);
    }
    const adaptive = bounded('If you spend a Willpower Point when you are about to roll', 'The GM has final say, but should give you some leeway.');
    const page = pages.find(p => /THE HUMAN TALENT: ADAPTIVE/.test(clean(p.text)));
    const helping = bounded('Other PCs or NPCs can help you succeed at a skill roll.', 'maximum modification from assistance is +3.');
    const gear = bounded('To increase your chance of success, you can use gear.', 'This is called the Gear Bonus.');
    const broken = pages.filter(p => /When an attribute score reaches zero/.test(clean(p.text))).map(p => ({
        source: citation(p), text: bounded('When an attribute score reaches zero', 'recovered a point of Empathy.') ?? null
    }));
    const helpingPage = pages.find(p => /Other PCs or NPCs can help you succeed/.test(clean(p.text)));
    const overrides = repo.db.prepare("SELECT title,override_scope FROM applicable_curated_rules WHERE campaign_id=? AND document_type='House Rule' AND override_scope<>''").all(id).filter(r => /\b(?:adaptive|talents?|kin|willpower|substitution|all)\b/i.test(String(r.override_scope)));
    return {
        overrides, adaptive: adaptive && page ? {
            text: adaptive, source: citation(page), cost: 1, timing: 'before-roll'
        } : null, helping: helping && helpingPage ? {
            text: helping, source: citation(helpingPage), dice: 'skill', perHelper: 1, maxHelpers: 3
        } : null, gear, broken, policy: 'Helping requires a declared, physically possible, capable helper; +1 Skill Die per helper up to three. Gear Dice require an established applicable item rating. A plausible situational bonus is a scoped GM ruling, not a universal rope rule. Broken restrictions depend on depleted attribute and the specific encounter; never assume unknown state is healthy.'
    };
}
function safeRules(repo: SqliteCampaignRepository, id: string) {
    try {
        return actionRuleEvidence(repo, id);
    }
    catch {
        return {
            adaptive: null, helping: null, gear: null, broken: [], overrides: [], unavailable: true, policy: 'Original rule evidence is unavailable or ambiguous. Do not invent a talent cost or printed modifier; use a precise source/state handoff.'
        };
    }
}
export function actionResolutionContext(repo: SqliteCampaignRepository, id: string, input: string, rolls: any[], principal?: CharacterPrincipal | null) {
    const s = repo.get(id)!.session, row = activeEncounter(repo, id);
    let procedure: ReturnType<typeof encounterProcedure> = null;
    try {
        if (row?.entryNumber)
            procedure = encounterProcedure(repo, id, row.entryNumber);
    }
    catch { /* Preserve continuity while source evidence is unavailable. */
    }
    const projection = row ? escapeProjection(repo,id,row,input,rolls) : null;
    const ongoingRequirements = procedure && 'requirements' in procedure ? (procedure.requirements ?? []).map(r => ({
        ...r, characterIds: r.actors === 'trapped' ? projection?.trapped ?? [] : s.characters.filter(c => !projection?.escaped.includes(c.id)).map(c => c.id), roundStatus: r.frequency === 'each-established-round' ? 'Requires established round and its check receipts; no round is inferred from a chat message.' : null
    })) : [];
    const declared = !/^\s*(?:what|how|why|can|could|would|should|if|suppose|["“])/i.test(input) && /\b(?:lowers?|uses?|climbs?|helps?|pulls?|attempts?|escapes?|waits?|waiting|hides?|hiding|observes?|observing|travels?|traveling|I will|we will|the party will)\b/i.test(input);
    return {
        ongoingRequirements, declaration: {
            text: input, explicit: declared, policy: 'An explicit action is already declared. Evaluate it, then go directly to the necessary roll, cost or narrow missing-state/justification question. Do not ask whether to perform that same action again.'
        }, actors: s.characters.map(ch => ({
            id: ch.id, name: ch.name, mayAuthorizeCost: mayReadCharacter(principal, id, ch.id), kin: ch.kin, conditions: Object.fromEntries(Object.entries(ch.sheet ?? {}).filter(([key]) => key.startsWith('cond-'))), readiness: actorReadiness(ch), talents: ch.sheet?.talents?.map(({ name, rank }) => ({
                name, rank
            })) ?? [], equipment: ch.sheet?.gear?.slice(0, 30).map(({ item, quantity, weight }) => ({
                item, quantity, weight
            })) ?? []
        })), rules: row ? safeRules(repo, id) : null, acceptedRulings: row?.rulings?.slice(-12) ?? [], verifiedRolls: rolls.map(r => ({
            id: r.rollId, characterId: r.characterId, skill: r.original.skill, successes: r.effective.successes, pushed: r.result.pushed, damageAlreadyProcessed: r.result.attributeDamage, gearDamageAlreadyProcessed: r.result.gearDamage, talentCostsAlreadyProcessed: r.effective.talents, willpowerAlreadyProcessed: r.result.willpower, substitution: r.substitution ?? null
        })), recentProcessedRolls: (s.dice ?? []).filter(card => row?.progress?.usedRollIds?.includes(card.id)).slice(-8).map(card => ({
            id: card.id, characterId: card.characterId, skill: card.original.skill, pushed: card.result.pushed, attributeDamageAlreadyProcessed: card.result.attributeDamage, gearDamageAlreadyProcessed: card.result.gearDamage, willpowerAlreadyProcessed: card.result.willpower, talentsAlreadyApplied: card.talentEffects ?? []
        })), encounterState: row ? {
            id: row.id, status: row.status, escaped: row.progress?.escapedCharacterIds ?? [], trapped: row.progress?.trappedCharacterIds ?? [], sourceProcedureIsAuthoritative: !!procedure
        } : null, policy: 'Combine the published encounter’s applicable continuing checks, source rules, known character state and paid talent bindings. A trapped character may owe a source-defined recurring check when an actual round is established; do not advance rounds or Quarter Days by narration. Rope use and justified talent substitutions are valid creative approaches. Do not replace uncertainty about ability, cost, exposure or modifiers with redundant confirmation. Missing state requires a precise clarification. Unsupported rescue/damage/round transitions use existing GM adjudication, never invented effects.'
    };
}
export function validateActionRulings(repo: SqliteCampaignRepository, id: string, input: string, reply: {
    text: string;
    actionRulings?: z.infer<typeof actionRulingSchema>[];
    rolls?: {
        characterId: string;
        skill: string;
    }[];
}, principal?: CharacterPrincipal | null) {
    const s = repo.get(id)!.session, row = activeEncounter(repo, id);
    if (row)
        for (const request of reply.rolls ?? []) {
            const actor = s.characters.find(c => c.id === request.characterId);
            if (actor && !actorReadiness(actor).unrestricted)
                return 'The requested actor has unknown or restricted current state. Apply the specific Broken/source restrictions or clarify missing state before requesting a skill roll.';
        }
    if (!reply.actionRulings?.length)
        return null;
    const rules = safeRules(repo, id);
    for (const r of reply.actionRulings ?? []) {
        const ch = s.characters.find(c => c.id === r.characterId), ready = ch ? actorReadiness(ch) : null;
        if (!mayReadCharacter(principal, id, r.characterId))
            return 'This scoped ruling requires authorization for the affected character; do not spend another player’s Willpower.';
        if (!row || !ch || !ready?.unrestricted)
            return 'This action needs verified current attributes and applicable Broken restrictions before a paid talent or roll modifier can be authorized.';
        if (!reply.text.includes(r.excerpt) || !standardSkill(r.forSkill))
            return 'A scoped ruling needs an accepted explanation and a canonical target skill.';
        if (r.kind === 'adaptive') {
            if ((reply.actionRulings ?? []).filter(a => a.kind === 'adaptive' && a.characterId === r.characterId).length > 1)
                return 'Authorize one next pre-roll substitution per character; duplicate talent costs are not permitted.';
            const name = ch.name.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const declared = new RegExp('\\b' + name + '\\s+(?:uses|activates|will use|will activate)\\s+Adaptive\\b', 'i').test(input);
            const owned = ch.sheet?.talents?.some(t => norm(t.name ?? '') === 'adaptive' && Number(t.rank) > 0);
            const existing = row.rulings?.find(a => a.kind === 'adaptive' && a.characterId === r.characterId && !a.rollId && standardSkill(a.useSkill)?.id === standardSkill(r.useSkill)?.id && a.date === s.campaign.date && a.quarter === s.campaign.quarter);
            if (!declared || rules.overrides.length || !input.toLowerCase().includes(r.useSkill.toLowerCase()) || standardSkill(r.useSkill)?.id === standardSkill(r.forSkill)?.id || !rules.adaptive || norm(ch.kin) !== 'human' || !owned || !standardSkill(r.useSkill) || !input.toLowerCase().includes('adaptive') || !input.toLowerCase().includes(ch.name.split(' ')[0].toLowerCase()) || (!existing && (ready.willpower ?? 0) < 1))
                return 'Adaptive requires the owned Human talent, an explicit justified declaration, a verified before-roll source and one available Willpower Point.';
        }
        else {
            if (r.helperId && !s.characters.some(c => c.id === r.helperId && actorReadiness(c).unrestricted))
                return 'The declared helper needs verified current attributes and applicable Broken restrictions before assistance can be authorized.';
            if (r.classification === 'published-assistance') {
                const helpers = (reply.actionRulings ?? []).filter(a => a.kind === 'modifier' && a.classification === 'published-assistance' && a.characterId === r.characterId && a.forSkill === r.forSkill);
                if (helpers.length > 3 || new Set(helpers.map(a => a.kind === 'modifier' ? a.helperId : undefined)).size !== helpers.length)
                    return 'Published assistance permits at most three distinct helpers, each counted once.';
            }
            if (r.item) {
                const owner = s.characters.find(c => c.id === (r.helperId ?? r.characterId));
                if (!owner?.sheet?.gear?.some(g => g.item?.toLowerCase().includes(r.item!.toLowerCase()) && Number(g.quantity ?? 1) > 0))
                    return 'The declared equipment must be established in the current inventory before granting an equipment-based ruling.';
            }
            if (/\b(?:every|all) ropes? (?:always )?(?:gives?|grants?|adds?)|ropes? always (?:gives?|grants?|adds?)/i.test(reply.text))
                return 'A situational equipment ruling cannot be presented as a universal published rope bonus.';
            if (r.classification === 'published-assistance') {
                const helper = s.characters.find(c => c.id === r.helperId);
                if (!rules.helping || r.value !== 1 || !helper || helper.id === ch.id || !actorReadiness(helper).unrestricted || !input.toLowerCase().includes(helper.name.split(' ')[0].toLowerCase()))
                    return 'Published assistance requires an identified capable helper and its actual source conditions; it is not a universal equipment bonus.';
            }
            if (!input.match(/\b(?:rope|help|assist|support|bonus|modifier)\b/i))
                return 'A situational modifier needs the declared fictional basis; do not invent a universal rule.';
        }
    }
    return null;
}
export function commitActionRulings(repo: SqliteCampaignRepository, id: string, operationId: string, input: string, reply: {
    text: string;
    actionRulings?: z.infer<typeof actionRulingSchema>[];
}, principal?: CharacterPrincipal | null) {
    if (!repo.db.isTransaction)
        throw Error('Action rulings require the accepted reply transaction.');
    const row = activeEncounter(repo, id);
    if (!row || !reply.actionRulings?.length)
        return;
    const error = validateActionRulings(repo, id, input, reply, principal);
    if (error)
        throw Error(error);
    const s = repo.get(id)!.session, rules = safeRules(repo, id);
    row.rulings ??= [];
    for (const [index, r] of reply.actionRulings.entries()) {
        const hash = createHash('sha256').update(JSON.stringify([
            input.trim().toLowerCase().replace(/\s+/g, ' '), r.characterId, standardSkill(r.forSkill)?.id, r.kind, r.kind === 'adaptive' ? standardSkill(r.useSkill)?.id : [
                r.classification, r.helperId, r.value
            ]
        ])).digest('hex');
        if (row.rulings.some(a => a.inputHash === hash && a.date === s.campaign.date && a.quarter === s.campaign.quarter && (a.kind !== 'adaptive' || !a.rollId)) || r.kind === 'adaptive' && row.rulings.some(a => a.kind === 'adaptive' && a.characterId === r.characterId && !a.rollId && a.date === s.campaign.date && a.quarter === s.campaign.quarter && standardSkill(a.useSkill)?.id === standardSkill(r.useSkill)?.id))
            continue;
        const ch = s.characters.find(c => c.id === r.characterId)!, wpBefore = actorReadiness(ch).willpower;
        if (r.kind === 'adaptive') {
            ch.sheet = {
                ...sheetFor(ch), willpower: String(actorReadiness(ch).willpower! - 1)
            };
        }
        const saved: ActionRuling = {
            ...r, id: operationId + ':' + index, date: s.campaign.date, quarter: s.campaign.quarter, createdAt: new Date().toISOString(), inputHash: hash, cost: r.kind === 'adaptive' ? 1 : 0, source: r.kind === 'adaptive' ? rules.adaptive!.source : r.classification === 'published-assistance' ? rules.helping!.source : null
        };
        row.rulings.push(saved);
        repo.db.prepare('INSERT INTO phase72_audit VALUES (?,?,?,?,?,?,?,?)').run(saved.id, id, principal!.playerId, 'source-action-ruling', JSON.stringify({
            willpower: wpBefore
        }), JSON.stringify({
            ...saved, willpowerAfter: actorReadiness(ch).willpower
        }), r.reason, saved.createdAt);
    }
    saveEncounter(repo, row);
    if (reply.actionRulings.some(r => r.kind === 'adaptive')) {
        writeStationarySession(repo, id, s);
    }
}
export function bindActionRuling(repo: SqliteCampaignRepository, id: string, card: PendingDice) {
    const row = activeEncounter(repo, id), s = repo.get(id)!.session;
    if (!row || !card.phase7 || card.metadata.utility)
        return;
    const ruling = row.rulings?.find(r => r.kind === 'adaptive' && !r.rollId && r.characterId === card.characterId && r.date === s.campaign.date && r.quarter === s.campaign.quarter && standardSkill(r.useSkill)?.id === standardSkill(card.original.skill)?.id);
    if (!ruling || ruling.kind !== 'adaptive' || card.metadata.attribute !== standardSkill(ruling.useSkill)?.attribute || !actorReadiness(s.characters.find(c => c.id === card.characterId)!).unrestricted)
        return;
    ruling.rollId = card.id;
    card.phase7.substitution = {
        rulingId: ruling.id, encounterId: row.id, forSkill: ruling.forSkill, useSkill: ruling.useSkill, cost: 1
    };
    saveEncounter(repo, row);
}
export function actionSkill(repo: SqliteCampaignRepository, id: string, rowId: string, r: any) {
    const row = activeEncounter(repo, id), binding = r.substitution;
    if (!row || row.id !== rowId || !binding)
        return standardSkill(r.original.skill)?.id;
    const ruling = row.rulings?.find(a => a.id === binding.rulingId && a.kind === 'adaptive' && a.rollId === r.rollId && a.characterId === r.characterId && a.cost === 1);
    return ruling && ruling.kind === 'adaptive' && Date.parse(r.createdAt) >= Date.parse(ruling.createdAt) && standardSkill(r.original.skill)?.id === standardSkill(ruling.useSkill)?.id ? standardSkill(ruling.forSkill)?.id : standardSkill(r.original.skill)?.id;
}
