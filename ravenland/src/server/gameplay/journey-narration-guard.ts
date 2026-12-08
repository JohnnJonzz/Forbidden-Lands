// One local validation of the existing response. Never a second provider call.
export function journeyNarrationConflict(text: string, raw: unknown) {
    const c = raw as {
        journeyAuthority?: {
            currentHex: string;
            pendingTarget: string | null;
            status: string;
        };
        journeyTransition?: {
            intent?: {
                status: string;
                after?: unknown;
            };
            notice?: string;
        };
        clock?: {
            hex?: string;
        };
        input?: string;
        party?: {
            name: string;
        }[];
        attachedRolls?: {
            effective?: {
                talents: unknown[];
            };
            result: {
                successes: number;
            };
        }[];
    };
    const authority = c.journeyAuthority, current = authority?.currentHex ?? c.clock?.hex;
    const waiting = authority?.status === 'waiting' || c.journeyTransition?.intent?.status === 'waiting';
    if (!authority && !c.journeyTransition)
        return null;
    for (const clause of text.split(/[.!?;\n]+/)) {
        if (/\b(?:have not|has not|haven't|hasn't|do not|don't|not yet|did not)\s+(?:arriv\w*|reach\w*|enter\w*)\b/i.test(clause))
            continue;
        if (/\b(?:years? ago|previously|earlier|last (?:year|season|week|session)|yesterday|remember(?:s|ed)? when|recall(?:s|ed)? when)\b/i.test(clause) && !/\b(?:now|currently|finally)\b/i.test(clause))
            continue;
        if (/\b(?:should|might|could|would|may|can)\s+(?:arriv\w*|reach\w*|enter\w*)\b/i.test(clause))continue;
        if(waiting&&/\b(?:after (?:a |the |one |an entire |a full )?quarter[ -]day|quarter[ -]day (?:is |was |has been )?(?:complete|over|spent)|(?:morning|day|evening|night) (?:gives way|turns) to (?:morning|day|evening|night)|(?:the|your|our) (?:journey|trek|travel) (?:is|was|has been) (?:complete|completed|finished))\b/i.test(clause))return 'The AI claimed uncommitted travel time/completion while this quarter is still open.';
        const partySubject = /\b(?:you|we|the party|the group|your party|the adventurers|your companions)\b/i.test(clause) || (c.party ?? []).some(p => clause.toLowerCase().includes(p.name.toLowerCase()));
        const inferredHeading = /^\s*(?:arrival|arriving|reaching|now (?:at|in)|at|in)\b/i.test(clause);
        if (!partySubject && !inferredHeading)
            continue;
        if (/\b(?:should|might|could|would|may|can)\s+(?:arriv\w*|reach\w*|enter\w*)\b/i.test(clause))
            continue;
        const arrivals = [...clause.matchAll(/\b(?:arriv(?:e|es|ed|ing|al)|reach(?:es|ed)?|enter(?:s|ed)?|(?:are|is|now|stands?|emerg(?:e|es|ed))\s+(?:now\s+)?(?:at|in|into)|made it to|set(?:s)? foot in|complet\w* (?:the |your |a )?(?:journey|travel)(?: to)?)\b[^.!?\n]{0,75}?\b([A-Z][a-zA-Z]?\d{2})\b/gi)];
        for (const arrival of arrivals)
            if (current && arrival[1].toLowerCase() !== current.toLowerCase())
                return 'The AI claimed uncommitted arrival at ' + arrival[1] + ' but the committed hex is ' + current + '.';
        if (waiting && /\b(?:(?:you|the party|the group|we) (?:have |has )?(?:arrived|reached|completed|traveled|travelled|arrive|arrives|reach|reaches))\b/i.test(clause) && !arrivals.some(m => m[1].toLowerCase() === current?.toLowerCase()))
            return 'The AI claimed uncommitted travel/time while this leg still requires a verified outcome.';
    }
    if (c.attachedRolls?.length && c.attachedRolls.every(r => !r.effective?.talents.length) && /\b(?:you (?:spend|spent) (?:a|one|1|two|2) (?:WP|Willpower)|(?:Path of the Forest|Path of Words|Path of Treasure|Nocturnal)[\s\S]{0,100}?(?:automatic(?:ally)? (?:success|succeed(?:s|ed)?)|turns? (?:the |your )?fail|guarantees? success))\b/i.test(text))
        return 'The AI claimed an unverified talent expenditure/effect. Apply the owned ability on the saved sheet result first.';
    return null;
}
