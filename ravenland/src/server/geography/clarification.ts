import type { SqliteCampaignRepository } from '../sqlite';
import { geographicSubjectTerms, geographicSourceAudit, mappedSupport } from './features';
import { geographicDisclosureConflict } from './context';

type SourceEvidence = ReturnType<typeof geographicSourceAudit>[number];
// Text-only recovery. Never return provider knowledge, rolls or state commands.
export function geographicClarificationAnalysis(repo: SqliteCampaignRepository, id: string, query: string, evidence: SourceEvidence[] | undefined) {
    // A direct address is conversational framing, not the question's intent.
    const question = query.trim().replace(/^(?:GM|Game Master)\s*[:,]\s*/i, '');
    const terms = geographicSubjectTerms(question);
    const source = terms.length === 1 ? evidence?.find(e => e.feature === terms[0]) : undefined;
    const checks = {
        questionIntent: /^(?:was|were|is|are|did|does|what|where|how|can you (?:explain|clarify)|please (?:explain|clarify)|explain|clarify)\b/i.test(question),
        sourceIntent: /\b(?:map|mapped|source|origin|previously|earlier|introduced|established|mention|mentioned|narration|testimony)\b/i.test(question),
        noActionRequest: !/\b(?:move|travel|head|walk|follow|advance|spend|consume|attack|discover|roll|attach|start|set|take)\b/i.test(question),
        singleSubject: terms.length === 1,
        publicSourceAudit: !!source,
        explanationConstructed: false,
        explanationValidated: false,
    };
    // Evaluate construction/validation independently so GM diagnostics identify every gate.
    if (!source) return { checks, recovery: null };
    const feature = source.feature;
    const mapped = source.mapped.filter(m => mappedSupport(repo,id,feature,m.hex,m.field,m.value));
    const sentences = [mapped.length
        ? `The available map records list ${mapped.map(m => `${m.value} at ${m.hex}`).join('; ')}.`
        : `I cannot verify the ${feature} in the available map records.`];
    // Do not repeat old prose or quotes: a contaminated narration can itself contain false source claims.
    sentences.push(source.npcDialogue.length
        ? `Original saved NPC dialogue mentions the ${feature}; that testimony alone does not establish map support or discovery.`
        : `I cannot verify earlier NPC testimony about the ${feature} from original saved dialogue.`);
    sentences.push(source.priorNarration.length
        ? `The ${feature} does appear in earlier GM narration. That confirms only that it was described. It does not establish a discovery.`
        : `I also cannot verify an earlier GM description of the ${feature} in the available conversation.`);
    if (!mapped.length && ['creek','stream','brook'].includes(feature))
        sentences.push(`A small unmapped ${feature} remains possible as a GM-created local feature.`);
    const text = sentences.join(' ');
    checks.explanationConstructed = true;
    checks.explanationValidated = !geographicDisclosureConflict(repo,id,{text},query);
    const recovery = { kind: 'geographic-provenance-clarification' as const, text,
        evidence: { mapped, npcMessageIds: source.npcDialogue.map(e=>e.messageId), narrationMessageIds: source.priorNarration.map(e=>e.messageId) } };
    return { checks, recovery: Object.values(checks).every(Boolean) ? recovery : null };
}
export function geographicClarificationRecovery(...args: Parameters<typeof geographicClarificationAnalysis>) {
    return geographicClarificationAnalysis(...args).recovery;
}
