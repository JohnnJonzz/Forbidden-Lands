import type {ActionRuling} from '../action-resolution';
import { z } from 'zod';
import { createHash, createHmac } from 'node:crypto';
import type { SqliteCampaignRepository } from '../../sqlite';
export const encounterPolicySchema=z.object({enabled:z.boolean(),breathingQuarters:z.number().int().min(0).max(2),approachPriority:z.boolean(),repeatDrawLimit:z.number().int().min(1).max(3),repeatable:z.array(z.number().int().min(1).max(43)).max(43),recurring:z.array(z.number().int().min(1).max(43)).max(43)}).strict();
export type EncounterPolicy=z.infer<typeof encounterPolicySchema>;
export const defaultPolicy:EncounterPolicy={enabled:true,breathingQuarters:1,approachPriority:true,repeatDrawLimit:3,repeatable:[26],recurring:[30,41]};
export const stableEncounter=(text:string)=>createHash('sha256').update(text).digest('hex').slice(0,32);
export interface EncounterReceipt {
 id:string;campaignId:string;triggerKey:string;triggerReceipt:string;kind:'hike'|'stationary'|'incident';date:string;quarter:string;hex:string;terrain:string;region:string|null;weatherId:string|null;weatherDescription:string;elapsed:number;
 status:'suppressed'|'none'|'selected'|'presented'|'deferred'|'resolved'|'source-unavailable'|'source-incomplete'|'repeat-deferred'|'incident';
 pacing:{state:string;reason:string;houseRule:boolean;siteId?:string};policy:EncounterPolicy;
 source?:{tableId:string;documentId:string;sha256:string;chunkId:string;page:number;frequencyChunkId:string};
 draws:{faces:[number,number];d66:number;entryNumber:number;accepted:boolean;reason:string}[];
 rulings?:ActionRuling[];
 progress?:{rollRevisions?:Record<string,number>;usedRollIds?:string[];escapedCharacterIds:string[];trappedCharacterIds:string[];actions:{replyId:string;input:string;kind:string;rolls:{id:string;characterId:string;skill:string;successes:number}[]}[]};
 entryIdentity?:string;watch?:{successes:number;policy:string};entryNumber?:number;repeatability?:'unique-house-rule'|'repeatable-house-rule'|'recurring-house-rule';opening?:string;selectedAt?:string;presentedAt?:string;presentationScene?:{date:string;quarter:string;hex:string};presentedElapsed?:number;messageId?:string;outcome?:{kind:string;summary:string;at:string;date:string;quarter:string};memoryIds?:string[];choices?:{input:string;at:string}[];createdAt:string;
}
export function encounterHistory(repo:SqliteCampaignRepository,id:string):EncounterReceipt[]{return repo.db.prepare('SELECT state_json FROM narrative_encounter_history WHERE campaign_id=? ORDER BY rowid').all(id).map(r=>JSON.parse(String(r.state_json)));}
export function saveEncounter(repo:SqliteCampaignRepository,r:EncounterReceipt){repo.db.prepare('INSERT INTO narrative_encounter_history VALUES (?,?,?,?) ON CONFLICT(campaign_id,id) DO UPDATE SET state_json=excluded.state_json').run(r.campaignId,r.id,r.triggerKey,JSON.stringify(r));}
export function encounterPolicy(repo:SqliteCampaignRepository,id:string){const row=repo.db.prepare('SELECT value FROM application_meta WHERE key=?').get('encounter-policy:'+id);return row?encounterPolicySchema.parse(JSON.parse(String(row.value))):structuredClone(defaultPolicy);}

export function encounterDie(campaignId:string,key:string,entropy:string){let counter=0;return (sides:number)=>{const limit=Math.floor(0x100000000/sides)*sides;for(;;){const n=createHmac('sha256',entropy).update(JSON.stringify(['encounter-dice-v1',campaignId,key,counter++])).digest().readUInt32BE();if(n<limit)return n%sides+1;}};}
