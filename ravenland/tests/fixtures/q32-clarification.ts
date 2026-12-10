import { randomUUID } from 'node:crypto';
import type { setup } from '../conversational-journey-fixture';
import { writeStationarySession } from '../../src/server/gameplay/completion';

export const liveQuestion = 'GM, was the small creek east of Q32 recorded on the original campaign map, mentioned by Elda, or introduced during your earlier narration? Please distinguish verified sources from previous descriptions. We are only clarifying the record, not taking any action.';
// Reconstruct the supplied diagnostic's evidence SHAPE in a disposable profile.
// These narration excerpts are synthetic, not recovered Windows message bodies.
export function prepareQ32(f: Awaited<ReturnType<typeof setup>>) {
    const hex = (coordinate: string, column: number, row: number, terrain: string | null) => ({coordinate,column,row,terrain,region:null,printedFeatures:[],waterways:[],routes:[]});
    f.store.import({source:{name:'Controlled Q32 diagnostic evidence shape',checksum:'fixture'},hexes:[hex('Q32',16,31,null),hex('Q30',16,29,'Dark Forest'),hex('P31',15,30,'Dark Forest')],edges:[['Q32','Q30'],['Q30','Q32'],['Q30','P31'],['P31','Q30']]},true);
    const s=f.repo.get(f.id)!.session;
    Object.assign(s.campaign,{hex:'Q32',quarter:'Day',date:'1st Springrise, 1165',location:'Q32',terrain:''});
    for(const text of ['A small creek murmurs east of the camp.','The creek runs beneath the trees.','The creek is quiet beside your resting place.'])
        s.messages.push({id:randomUUID(),role:'gm',author:'AI Game Master',provider:'mock',text});
    f.repo.db.exec('BEGIN');writeStationarySession(f.repo,f.id,s);f.repo.db.exec('COMMIT');
}
