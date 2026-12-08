import { z } from 'zod';
import { standardSkill } from '../../lib/rules/character-registry';
import type { SqliteCampaignRepository } from '../sqlite';
import { requireCharacterAccess, type CharacterPrincipal } from '../character-access';
import { sheetFor, applySheet } from '../../lib/character-sheet';
import { combatPages, citation } from '../combat/sources';
import { talentContextSchema, type TalentAbility, type TalentEffect, effectiveRoll } from '../../lib/dice/talent';
import type { PendingDice } from '../../lib/dice/schema';
import { requireProfile } from './profile';
import { simpleMode } from './simple-mode';
import { testRun, assertRun } from './test-runs';
import { digest } from './roll-store';
import { writeStationarySession } from './completion';
import { journeyRollConsumed, journeyRollContext } from './conversational-journey';
import { visualEntities } from './living-visuals';
const key = z.object({ campaignId: z.string().uuid(), actorId: z.string(), rollId: z.string().uuid() }).strict();
export const talentCommand = key.extend({ operationId: z.string().uuid(), revision: z.number().int().positive(), choice: z.string().min(1).max(80) }).strict();
const tidy = (s: string) => s.normalize('NFKC').replace(/\u00ad/g, '').replace(/-\s+/g, '').replace(/\s+/g, ' ').trim();
function load(repo: SqliteCampaignRepository, c: z.infer<typeof key>, p: CharacterPrincipal | null, file?: string) {
    key.parse({ campaignId: c.campaignId, actorId: c.actorId, rollId: c.rollId });
    requireCharacterAccess(p, c.campaignId, c.actorId);
    if (requireProfile(repo, file).campaignId !== c.campaignId || !simpleMode(repo, c.campaignId))
        throw Error('Talent application requires this conversational Phase 7 profile.');
    const s = repo.get(c.campaignId)!.session, card = s.dice?.find(d => d.id === c.rollId && d.characterId === c.actorId), ch = s.characters.find(ch => ch.id === c.actorId);
    if (!card || !ch)
        throw Error('Select an actual saved roll owned by this character.');
    const run = testRun(repo, c.campaignId)!;
    if (card.phase7?.runId !== run.id)
        throw Error('This roll is not part of the current profile run.');
    return { s, card, ch, run };
}
function frozen(repo: SqliteCampaignRepository, id: string, run: string, card: PendingDice) { return card.status !== 'Pending' || !!card.phase7?.resource || card.metadata.isArmor || !!card.combatContext || !!card.procedureContext || !!card.phase7?.requestId || journeyRollConsumed(repo, id, run, card.id) || !!repo.db.prepare('SELECT 1 FROM phase7_roll_bindings WHERE roll_id=? AND active=1').get(card.id); }
function context(repo: SqliteCampaignRepository, id: string, card: PendingDice) {
    const s = repo.get(id)!.session;
    const rows = repo.db.prepare("SELECT packet_json FROM phase7_shared_batches WHERE campaign_id=? AND status='complete' ORDER BY rowid DESC LIMIT 20").all(id);
    for (const row of rows) {
        const p = JSON.parse(String(row.packet_json));
        if (!p.requestedAt || p.requestedAt > card.createdAt)
            continue;
        const source = repo.db.prepare('SELECT scene_json FROM phase7_gm_turns WHERE id=?').get(p.providerDiagnostics?.requestId ?? '');
        // Service tests may omit the outer turn; actual stored requests must still carry a matching scene.
        const scene = source ? JSON.parse(String(source.scene_json)) : p.requestedScene;
        if (!scene || scene.hex !== s.campaign.hex || scene.date !== s.campaign.date || scene.quarter !== s.campaign.quarter)
            continue;
        for (const request of p.requested ?? []) {
            if (request.characterId !== card.characterId)
                continue;
            const parsed = talentContextSchema.safeParse(request.talentContext);
            if (!parsed.success)
                continue;
            const ctx = parsed.data;
            if (ctx.kind === 'supply') {
                if (card.metadata.utility?.kind !== 'Custom' || card.metadata.utility.expression !== 'D6' || card.metadata.utility.faces.length !== 1)
                    continue;
            }
            else if ((standardSkill(request.skill)?.id ?? request.skill.toLowerCase()) !== (standardSkill(card.result.skill)?.id ?? card.result.skill.toLowerCase()))
                continue;
            return ctx;
        }
    }
    return undefined;
}
interface Option {
    id: string;
    ability: TalentAbility;
    name: string;
    rank: number;
    cost: number;
    action: string;
    kind: TalentEffect['kind'];
    addedSuccesses: number;
    context: string;
    source: TalentEffect['source'];
    disabled?: string;
}
function offers(repo: SqliteCampaignRepository, id: string, card: PendingDice) {
    const s = repo.get(id)!.session, ch = s.characters.find(c => c.id === card.characterId)!, sheet = sheetFor(ch), wp = /^\d+$/.test(String(sheet.willpower)) ? Number(sheet.willpower) : 0;
    const rank = (name: string) => { const value = sheet.talents?.find(t => tidy(t.name ?? '').toLowerCase() === name.toLowerCase())?.rank ?? ''; return ['Nocturnal', 'Psychic Power'].includes(name) && sheet.talents?.some(t => tidy(t.name ?? '').toLowerCase() === name.toLowerCase()) ? 1 : /^[1-3]$/.test(value) ? Number(value) : 0; };
    const profession = String(sheet.profession ?? ch.profession).toLowerCase(), kin = String(sheet.kin ?? ch.kin).toLowerCase(), ctx = context(repo, id, card), raw = card.result, options: Option[] = [];
    if (!['Path of the Forest', 'Path of Words', 'Path of Treasure', 'Nocturnal'].some(name => rank(name)) || !ctx && !card.phase7?.journey)
        return [];
    const pages = combatPages(repo, id, 'handbook').map(p => ({ ...p, text: tidy(p.text) }));
    const add = (ability: TalentAbility, name: string, needed: number, cost: number, action: string, proof: RegExp, detail: string, kind: TalentEffect['kind'] = 'automatic', amount = 0) => {
        if (rank(name) < needed)
            return;
        const house = repo.db.prepare("SELECT override_scope FROM applicable_curated_rules WHERE campaign_id=? AND document_type='House Rule'").all(id).some(r => { const t = String(r.override_scope).toLowerCase(); return t.includes(name.toLowerCase()) || /talent|willpower|automatic success/.test(t); });
        const privateHouse = repo.db.prepare("SELECT 1 FROM applicable_source_documents d JOIN source_chunks c ON c.document_id=d.id WHERE d.campaign_id=? AND d.category='House Rules' AND (lower(c.text) LIKE ? OR lower(c.text) LIKE '%talent%') LIMIT 1").get(id, '%' + name.toLowerCase() + '%');
        if (house || privateHouse)
            return;
        const page = pages.find(p => proof.test(p.text));
        if (!page)
            return;
        if (cost > 1 && kin.replace(/[^a-z]/g, '') === 'halfelf' && rank('Psychic Power') && pages.some(p => /first WP counts? as two/i.test(p.text))) {
            cost--;
            detail += '; verified Psychic Power counts the first WP as two.';
        }
        options.push({ id: ability + ':' + cost, ability, name, rank: needed, cost, action, kind, addedSuccesses: amount, context: detail, source: citation(page), ...(wp < cost ? { disabled: 'Requires ' + cost + ' WP; ' + wp + ' available.' } : {}) });
    };
    const nav = journeyRollContext(repo, id, testRun(repo, id)!.id, ch.id, raw.skill), bound = card.phase7?.journey;
    const navigation = nav && bound && digest(nav) === digest(bound) && nav.role === 'Navigation';
    if (profession === 'hunter' && raw.successes === 0 && !card.metadata.utility && /^survival$/i.test(raw.skill)) {
        const proof = /PATH OF THE FOREST.*LEAD THE WAY.*succeed automatically.*spend a Willpower Point.*roll first.*fail/i;
        if (navigation || ctx?.kind === 'activity' && ctx.activity === 'Lead the Way')
            add('forest-navigation', 'Path of the Forest', 1, 1, 'Lead the Way', proof, 'Current navigation segment ' + (nav?.segmentId ?? 'GM request'));
        if (ctx?.kind === 'activity' && ctx.activity === 'Forage')
            add('forest-forage', 'Path of the Forest', 1, 1, 'Forage', proof, 'Established Forage request');
        if (ctx?.kind === 'activity' && ctx.activity === 'Hunt')
            add('forest-hunt', 'Path of the Forest', 1, 1, 'Hunt', proof, 'Established Hunt request');
    }
    if (profession === 'hunter' && raw.successes === 0 && /^endurance$/i.test(raw.skill) && ctx?.kind === 'activity' && ctx.activity === 'Cold')
        add('forest-cold', 'Path of the Forest', 2, 1, 'Cold Endurance', /PATH OF THE FOREST.*RANK 2.*endure cold.*automatically succeed.*WP.*roll first/i, 'Established cold-endurance request');
    if (profession === 'peddler' && raw.successes === 0 && /^manipulation$/i.test(raw.skill) && ctx?.kind === 'convince' && visualEntities(repo, id).some(e => e.kind === 'npc' && e.id === ctx.npcId))
        add('words', 'Path of Words', 2, 1, 'Convince NPC', /PATH OF WORDS.*RANK 2.*MANIPULATE.*believe.*succeed automati.*roll first/i, 'NPC ' + ctx.npcId + ': ' + ctx.statement);
    if (profession === 'peddler' && ctx?.kind === 'supply') {
        const location = s.locations?.find(l => l.id === ctx.locationId && l.hex === s.campaign.hex && l.status === 'Visited' && ['Village', 'Castle'].includes(l.type));
        const escaped = ctx.item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const matches = pages.filter(p => /SUPPLY/.test(p.text)).flatMap(p => [...p.text.matchAll(new RegExp('(?:^|\\s)' + escaped + '\\s+\\d+(?:[.,]\\d+)?\\s+(?:copper|silver|gold)\\s+(Uncommon|Rare)\\b', 'gi'))].map(m => ({ rarity: m[1].toLowerCase(), page: p.startPage })));
        const rarities = new Set(matches.map(m => m.rarity)), utility = card.metadata.utility;
        if (location && rarities.size === 1 && utility?.kind === 'Custom' && utility.expression === 'D6' && utility.faces.length === 1) {
            const rarity = matches[0].rarity, cost = rarity === 'rare' ? 2 : 1;
            const failed = utility.faces[0] < (rarity === 'rare' ? 6 : 4);
            if (failed)
                add('treasure', 'Path of Treasure', 2, cost, 'Supply availability', /RANK 2.*Supply roll.*Uncommon.*2 WP.*Rare.*roll first.*fail/i, ctx.item + ' · ' + rarity + ' · ' + location.name + ' · original PDF page ' + matches[0].page);
        }
    }
    if (kin === 'goblin' && /^(?:stealth|sneak)$/i.test(raw.skill) && ctx?.kind === 'stealth' && ['Dark', 'Dim'].includes(ctx.lighting))
        for (let n = 1; n <= Math.max(1, Math.min(10, wp)); n++)
            add('nocturnal', 'Nocturnal', 1, n, 'Stealth', /dark or dimly lit.*Willpower.*extra.*roll first.*after/i, 'Established ' + ctx.lighting.toLowerCase() + ' lighting', 'added_successes', n);
    return options;
}
export function talentOptions(repo: SqliteCampaignRepository, raw: unknown, p: CharacterPrincipal | null, file?: string) {
    const c = key.parse(raw), { card, ch, run } = load(repo, c, p, file), owned = sheetFor(ch).talents?.some(t => ['path of the forest', 'path of words', 'path of treasure', 'nocturnal'].includes(tidy(t.name ?? '').toLowerCase())) ?? false;
    const base = { rollId: card.id, revision: card.phase7!.revision, supportedTalentOwner: owned };
    if (frozen(repo, c.campaignId, run.id, card))
        return { ...base, options: [], reason: 'This saved roll was consumed by a journey or another authoritative procedure. Its historical result cannot be reopened; no WP has been spent by this request.' };
    if (card.talentEffects?.length)
        return { ...base, options: [], reason: 'A talent is already recorded on this result.' };
    const options = offers(repo, c.campaignId, card);
    const unbound = /^survival$/i.test(card.result.skill) && !journeyRollContext(repo, c.campaignId, run.id, ch.id, card.result.skill);
    return { ...base, options, ...(!options.length && owned && card.result.successes === 0 ? { reason: unbound ? 'This Survival roll has no matching current navigation binding or verified qualifying action. Chat claims cannot rebind it; its dice and WP are unchanged.' : 'No supported effect is verified for this skill, rank and current circumstances. Existing dice and WP are unchanged.' } : {}) };
}
export function applyTalent(repo: SqliteCampaignRepository, raw: unknown, p: CharacterPrincipal | null, file?: string) {
    const c = talentCommand.parse(raw);
    load(repo, c, p, file);
    const fp = digest({ ...c, playerId: p!.playerId });
    repo.db.exec('BEGIN IMMEDIATE');
    try {
        const old = repo.db.prepare('SELECT fingerprint,result_json FROM phase7_roll_commands WHERE campaign_id=? AND operation_id=?').get(c.campaignId, c.operationId);
        const response = () => { const { card, ch } = load(repo, c, p, file); return { card, character: ch, effective: effectiveRoll(card) }; };
        if (old) {
            if (old.fingerprint !== fp)
                throw Error('Operation ID reused with different talent parameters.');
            repo.db.exec('COMMIT');
            return { ...response(), replayed: true };
        }
        const { s, card, ch, run } = load(repo, c, p, file);
        assertRun(repo, c.campaignId, run.id);
        if (frozen(repo, c.campaignId, run.id, card))
            throw Error('This roll was consumed by an authoritative resolution or bound procedure. Its historical result cannot be changed.');
        const existing = card.talentEffects?.find(e => e.ability === c.choice.split(':')[0]);
        if (existing) {
            if (c.choice !== existing.ability + ':' + existing.cost)
                throw Error('A talent amount is already recorded on this result.');
            repo.db.prepare('INSERT INTO phase7_roll_commands VALUES (?,?,?,?)').run(c.campaignId, c.operationId, fp, JSON.stringify({ rollId: card.id }));
            repo.db.exec('COMMIT');
            return { ...response(), replayed: true };
        }
        if (card.talentEffects?.length)
            throw Error('This result already has a final talent effect.');
        if (c.revision !== card.phase7!.revision)
            throw Error('The saved roll revision changed. Refresh the result before applying a talent.');
        if(repo.db.prepare("SELECT 1 FROM phase7_gm_turns WHERE campaign_id=? AND run_id=? AND status='processing' AND lease_until>? LIMIT 1").get(c.campaignId,run.id,Date.now()))throw Error('Wait for the current GM reply before applying a new talent effect. No WP or outcome was changed.');
        const option = offers(repo, c.campaignId, card).find(o => o.id === c.choice);
        if (!option)
            throw Error('That owned talent is not eligible for this saved result and established context.');
        if (option.disabled)
            throw Error(option.disabled);
        const sheet = structuredClone(sheetFor(ch)), wp = Number(sheet.willpower);
        if (!Number.isInteger(wp) || wp < option.cost || wp > 10)
            throw Error('Insufficient verified Willpower.');
        sheet.willpower = String(wp - option.cost);
        s.characters[s.characters.findIndex(v => v.id === ch.id)] = applySheet(ch, sheet);
        card.talentEffects = [{ id: c.operationId, ability: option.ability, name: option.name, rank: option.rank, cost: option.cost, kind: option.kind, addedSuccesses: option.addedSuccesses, action: option.action, context: option.context, rollRevision: card.phase7!.revision, runId: run.id, createdAt: new Date().toISOString(), source: option.source }];
        card.phase7!.revision++;
        card.phase7!.pushAllowed = false;
        writeStationarySession(repo, c.campaignId, s);
        repo.db.prepare('INSERT INTO phase7_roll_commands VALUES (?,?,?,?)').run(c.campaignId, c.operationId, fp, JSON.stringify({ rollId: card.id }));
        repo.db.exec('COMMIT');
        return { ...response(), replayed: false };
    }
    catch (e) {
        if (repo.db.isTransaction)
            repo.db.exec('ROLLBACK');
        throw e;
    }
}
