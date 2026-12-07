import type {JournalEntry} from '../../lib/types';
const tokens=(v:string)=>[...new Set(v.toLowerCase().normalize('NFKC').replace(/cattle/g,'livestock').replace(/reported|says|said|alleges/g,'claims').match(/[a-z0-9]{3,}/g)??[])].filter(w=>!['the','and','that','with','from','was','were','has','have','her','his','their','near','about','this'].includes(w));
function same(a:string,b:string){const x=tokens(a),y=tokens(b);return !!x.length&&x.length===y.length&&x.every(w=>y.includes(w));}
export function repeatedJournal(entries:JournalEntry[],j:{title:string;text:string;discoveries:string[];decisions:string[];objectives:string[];significance?:string},hex:string){
 const facts=[...j.discoveries,...j.decisions,...j.objectives].filter(Boolean);
 return entries.some(old=>{
  if(old.knowledge?.review==='archived')return false;
  if(old.knowledge&&old.knowledge.hex!==hex&&!['clue','discovery','relationship'].includes(j.significance??''))return false;
  if(same(old.text,j.text))return true;
  const prior=[...(old.knowledge?.discoveries??[]),...(old.knowledge?.decisions??[]),...(old.knowledge?.objectives??[])];
  // Reusing the same recorded facts is a recap, even when prose/title changes.
  // New facts must remain recordable; do not use loose fuzzy text similarity.
  return facts.length>0&&facts.every(f=>prior.some(p=>same(p,f)));
 });
}
export const historicalRecall=(text:string)=>/^\s*(?:remind me|what did|who was|where did|recap\b|summari[sz]e\b|tell me again)/i.test(text);

export function supportedAccount(text:string,source:string){
 const a=tokens(text),b=new Set(tokens(source));
 if(!a.length)return false;
 if(a.some(w=>/^\d+$/.test(w)&&!b.has(w)))return false;
 const critical=['not','never','north','south','east','west','dead','killed','resolved'];
 if(critical.some(w=>a.includes(w)&&!b.has(w)))return false;
 return a.filter(w=>b.has(w)).length/a.length>=.7;
}
