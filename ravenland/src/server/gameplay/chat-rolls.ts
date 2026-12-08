import {effectiveRoll} from '../../lib/dice/talent';
import type {SqliteCampaignRepository} from '../sqlite';
import {type CharacterPrincipal,requireCharacterAccess} from '../character-access';
import {tableGM} from '../narrative/authority';
import {requireProfile} from './profile';
import {simpleMode} from './simple-mode';
import {testRun} from './test-runs';
import {rollChatSummary} from '../../lib/dice/chat-summary';
import {z} from 'zod';
export function chatRoll(repo:SqliteCampaignRepository,campaignId:string,characterId:string,rollId:string,p:CharacterPrincipal|null,file?:string){
 z.string().uuid().parse(rollId);
 const profile=requireProfile(repo,file);
 if(profile.campaignId!==campaignId||!simpleMode(repo,campaignId))throw Error('Roll attachment requires this isolated conversational campaign.');
 if(!p?.grants.some(g=>g.campaignId===campaignId)||!tableGM(repo,campaignId,p).isTableGM)requireCharacterAccess(p,campaignId,characterId);
 const s=repo.get(campaignId)!.session,card=s.dice?.find(d=>d.id===rollId&&d.characterId===characterId),ch=s.characters.find(c=>c.id===characterId);
 if(!card||!ch)throw Error('That saved roll is not available for this campaign character.');
 if(card.phase7?.runId&&card.phase7.runId!==testRun(repo,campaignId)?.id)throw Error('That saved roll belongs to a previous test run.');
 return {effective:effectiveRoll(card),rollId:card.id,characterId:ch.id,character:ch.name,summary:rollChatSummary(card,ch.name),original:card.original,result:card.result,metadata:card.metadata,gearDamageApplied:card.gearDamageApplied,gearDamageManual:card.gearDamageManual};
}
export function attachedChatRolls(repo:SqliteCampaignRepository,id:string,text:string,p:CharacterPrincipal|null,file?:string){
 const ids=[...new Set([...text.matchAll(/\[Saved roll: ([a-f0-9-]{36})\]/gi)].map(m=>m[1]))];
 if(ids.length>8)throw Error('Attach at most eight saved rolls per message.');
 const s=repo.get(id)!.session;
 return ids.map(rollId=>{const card=s.dice?.find(d=>d.id===rollId);if(!card)throw Error('Attached saved roll not found in this campaign.');return chatRoll(repo,id,card.characterId,rollId,p,file);});
}
