import type { SqliteCampaignRepository } from '../sqlite';
import { geographicSubjectTerms, geographicSourceAudit, mappedSupport } from './features';
import { geographicDisclosureConflict } from './context';

type SourceEvidence = ReturnType<typeof geographicSourceAudit>[number];
// Text-only recovery. Never return provider knowledge, rolls or state commands.
export function geographicClarificationRecovery(repo: SqliteCampaignRepository, id: string, query: string, evidence: SourceEvidence[] | undefined) {
    if (!/^(?:was|were|is|are|did|does|what|where|how|can you (?:explain|clarify)|please (?:explain|clarify)|explain|clarify)\b/i.test(query.trim())
        || !/\b(?:map|mapped|source|origin|previously|earlier|introduced|established|mention|mentioned|narration|testimony)\b/i.test(query)
        || /\b(?:move|travel|head|walk|follow|advance|spend|consume|attack|discover|roll|attach|start|set|take)\b/i.test(query)) return null;
    const terms = geographicSubjectTerms(query);
    if (terms.length !== 1) return null;
    const source = evidence?.find(e => e.feature === terms[0]);
    if (!source) return null;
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
    const text = sentences.join(' ');
    if (geographicDisclosureConflict(repo,id,{text},query)) return null;
    return { kind: 'geographic-provenance-clarification' as const, text,
        evidence: { mapped, npcMessageIds: source.npcDialogue.map(e=>e.messageId), narrationMessageIds: source.priorNarration.map(e=>e.messageId) } };
}
