import boundaries from '../../quarter-resolution/encounter-boundaries.json';
import { combatPages, citation } from '../../combat/sources';
import { encounterSelection } from '../../narrative/encounters';
import { readAloud } from '../../quarter-resolution/director';
import type { SqliteCampaignRepository } from '../../sqlite';
export function encounterSources(repo:SqliteCampaignRepository,id:string,terrain:string){
 const frequency=combatPages(repo,id,'handbook').find(p=>/once every Quarter Day while you HIKE[\s\S]*once per day/i.test(p.text.replace(/-\s+/g,'').replace(/\s+/g,' ')));
 if(!frequency)throw Error('Original Handbook hiking/stationary encounter frequency is not verified.');
 const table=encounterSelection(repo,id,terrain,[1,1]);
 const row=repo.db.prepare('SELECT document_id,sha256,start_page FROM source_chunks JOIN source_documents ON source_documents.id=source_chunks.document_id WHERE source_chunks.id=?').get(table.sourceId)!;
 return {tableId:'gmg-fifth:terrain-d66:'+String(row.sha256),documentId:String(row.document_id),sha256:String(row.sha256),chunkId:table.sourceId,page:Number(row.start_page),frequencyChunkId:citation(frequency).chunkId};
}
export { encounterSelection, readAloud };

// Same narrow source-backed distant-procession choice as the existing avoidance adapter,
// without invoking its disabled activity controller or claiming generic escape success.
export function verifiedDistantProcession(repo:SqliteCampaignRepository,id:string){
 const pages=combatPages(repo,id,'guide').map(p=>p.text.replace(/-\s+/g,'').replace(/\s+/g,' '));
 return pages.some(t=>/safe distance[\s\S]*SNEAK away undetected/i.test(t))&&pages.some(t=>/THE ORCISH FUGITIVE/.test(t)&&/on their way back to[\s\S]*their clan/i.test(t));
}

// Private constraints for the existing trusted narrator, never a public read-aloud.
// Stop at this entry's terrain footer; refuse ambiguous extraction across entries.
export function encounterPrivateNotes(repo:SqliteCampaignRepository,id:string,n:number){
 const opening=readAloud(repo,id,n);if(!opening)return null;
 const text=combatPages(repo,id,'guide').map(p=>p.text.replace(/[^\r\n]*\(Order #\d+\)[^\r\n]*/g,'').replace(/-\s*\n\s*/g,'').replace(/\s+/g,' ').replace(/(?:chapter\s*7|e\s*n\s*c\s*o\s*u\s*n\s*t\s*e\s*r\s*s)\s+1[4-6]\d\b/gi,'')).join(' ');
 const tail=opening.slice(-100),start=text.indexOf(tail);if(start<0)return null;
 const end=text.indexOf('TERRAIN TYPES:',start+tail.length);if(end<0||end-start>7000)return null;
 const notes=text.slice(start+tail.length,end).trim();
 for(const [number,boundary] of Object.entries(boundaries)){if(Number(number)===n)continue;const parts='parts' in boundary?boundary.parts:[boundary];if(parts.some(part=>notes.includes(part.start)))return null;}
 return notes?notes.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map(s=>s.trim()).slice(0,40)??[notes]:null;
}
