import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup } from '../conversational-journey-fixture';
import { SourcebookLibrary } from '../../src/server/sourcebooks/library';
import { FileSourcebookStorage } from '../../src/server/sourcebooks/storage';
let cached:Promise<{docs:Record<string,any>[];chunks:Record<string,any>[];key:string;bytes:Buffer}>|undefined;
export async function encounterFixture(terrain='Forest'){
 const f=await setup(terrain);
 if(!cached)cached=(async()=>{const bytes=readFileSync(join(process.env.RAVENLAND_REAL_SOURCEBOOK_DIR??'/tmp/ravenland-private-sourcebooks','Forbidden_Lands_Gamemasters_Guide_5th_printing.r.pdf')),library=new SourcebookLibrary(f.repo,new FileSourcebookStorage(f.p.sourcebooks));const upload=await library.upload(f.id,{title:'Forbidden Lands Gamemasters Guide',category:'Rules',visibility:'GM Only'},'Forbidden_Lands_Gamemasters_Guide_5th_printing.r.pdf',new ReadableStream({start(c){c.enqueue(bytes);c.close();}}));await library.index(f.id,upload.document.id);return{docs:f.repo.db.prepare('SELECT * FROM source_documents WHERE id=?').all(upload.document.id) as any[],chunks:f.repo.db.prepare('SELECT * FROM source_chunks WHERE document_id=?').all(upload.document.id) as any[],key:String(f.repo.db.prepare('SELECT storage_key FROM source_documents WHERE id=?').get(upload.document.id)!.storage_key),bytes};})();
 const cache=await cached;
 if(!f.repo.db.prepare('SELECT 1 FROM source_documents WHERE id=?').get(cache.docs[0].id)){
  for(const [table,rows] of [['source_documents',cache.docs.map(d=>({...d,campaign_id:f.id}))],['source_chunks',cache.chunks]] as const)for(const row of rows){const keys=Object.keys(row);f.repo.db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`).run(...keys.map(k=>(row as Record<string,any>)[k]));}
  writeFileSync(join(f.p.sourcebooks,cache.key),cache.bytes);
 }
 // Controlled narrators explicitly implement the one-owner composition contract.
 const say=f.say;f.say=(text:string,narrator:any=async()=>({text:'The scene continues.'}))=>say(text,async(c:any)=>{const reply=await narrator(c);return c.encounter?.needsPresentation?{...reply,text:c.encounter.opening+'\n\n'+reply.text}:reply;});
 return f;
}
