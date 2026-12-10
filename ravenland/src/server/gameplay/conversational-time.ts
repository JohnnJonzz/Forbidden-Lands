import { encounterStationary } from './encounters/director';
import type { SqliteCampaignRepository } from '../sqlite';
import type { CharacterPrincipal } from '../character-access';
import { tableGM } from '../narrative/authority';
import { advanceQuarter } from '../../lib/journey/clock';
import { writeStationarySession } from './completion';
import { assertCurrentGMTurn, synchronizeOwnedWorldScene } from './gm-turns';
import { journeyContext } from './conversational-journey';

// Explicit bounded clock instructions, not inferred activity completion or recovery.
export function timePassageIntent(input: string): 'quarter'|'morning'|null {
    const text=input.trim().replace(/^(?:GM|Game Master)\s*[:,]\s*/i,'').replace(/[.!]$/,'');
    if (/^(?:please )?advance (?:the clock (?:by|to) )?(?:one|the next|a) quarter(?:[- ]day)?$/i.test(text)) return 'quarter';
    if (/^(?:(?:we|the party) (?:sleep|rest|wait)|(?:please )?advance (?:the clock|time)) (?:until|to) (?:the next |next )?morning$/i.test(text)) return 'morning';
    return null;
}
export function prepareTimePassage(repo: SqliteCampaignRepository, c: {campaignId:string;runId:string;operationId:string;text:string}, principal: CharacterPrincipal|null) {
    const intent=timePassageIntent(c.text);
    if (!intent) return null;
    // Same actual authority as the existing manual clock control.
    if (!tableGM(repo,c.campaignId,principal).isTableGM) throw Error('Only the Table GM may explicitly advance the clock. No time or weather changed.');
    repo.db.exec('BEGIN IMMEDIATE');
    try {
        assertCurrentGMTurn();
        const row=repo.db.prepare('SELECT packet_json FROM phase7_shared_batches WHERE id=?').get(c.operationId)!;
        const packet=JSON.parse(String(row.packet_json));
        if (packet.timeTransition) { repo.db.exec('COMMIT'); return packet.timeTransition; }
        const encounterBefore=repo.get(c.campaignId)!.session, s=structuredClone(encounterBefore), before={date:s.campaign.date,quarter:s.campaign.quarter,hex:s.campaign.hex};
        const journey=journeyContext(repo,c.campaignId,c.runId).intent;
        if(journey && ['waiting','interrupted'].includes(journey.status)) throw Error('The unresolved journey cannot be completed by a clock instruction. No time or weather changed.');
        if(intent==='morning'&&s.campaign.quarter==='Morning') {repo.db.exec('COMMIT');return null;}
        s.calendarState??={anchorDate:s.campaign.date,anchorQuarter:s.campaign.quarter,elapsedQuarters:0};
        let elapsed=0;
        do { Object.assign(s.campaign,advanceQuarter(s.campaign.date,s.campaign.quarter,s.environment?.calendar));s.calendarState.elapsedQuarters++;elapsed++; }
        while(intent==='morning'&&s.campaign.quarter!=='Morning'&&elapsed<4);
        writeStationarySession(repo,c.campaignId,s);
        encounterStationary(repo,c.campaignId,c.operationId,encounterBefore,s);
        synchronizeOwnedWorldScene(repo,c.campaignId,c.operationId);
        const transition={committed:true,before,after:{date:s.campaign.date,quarter:s.campaign.quarter,hex:s.campaign.hex},elapsedQuarters:elapsed,weatherId:s.environment?.currentWeatherId??null,notice:'The authorized clock advanced. No sleep recovery, conditions, inventory, dice or journey completion were inferred.'};
        repo.db.prepare('UPDATE phase7_shared_batches SET packet_json=? WHERE id=?').run(JSON.stringify({...packet,timeTransition:transition}),c.operationId);
        repo.db.prepare('INSERT INTO phase72_audit VALUES (?,?,?,?,?,?,?,?)').run(c.operationId,c.campaignId,principal!.playerId,'conversational-time',JSON.stringify(before),JSON.stringify(transition.after),c.text,new Date().toISOString());
        repo.db.exec('COMMIT');return transition;
    } catch(error) { if(repo.db.isTransaction) repo.db.exec('ROLLBACK'); throw error; }
}
