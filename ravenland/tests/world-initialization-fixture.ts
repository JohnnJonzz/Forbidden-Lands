import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { simpleFixture } from './simple-gameplay-fixture';
import { SourcebookLibrary } from '../src/server/sourcebooks/library';
import { FileSourcebookStorage } from '../src/server/sourcebooks/storage';
import { SqliteMapStore } from '../src/server/map/store';
import { testRun } from '../src/server/gameplay/test-runs';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
export async function worldFixture(realMapDatabase?:string) {
  const f = await simpleFixture();
  try {
    const library = new SourcebookLibrary(f.repo, new FileSourcebookStorage(f.p.sourcebooks));
    const bytes = readFileSync(join(process.env.RAVENLAND_REAL_SOURCEBOOK_DIR ?? '/tmp/ravenland-private-sourcebooks', 'Forbidden_Lands_Gamemasters_Guide_5th_printing.r.pdf'));
    const doc = await library.upload(f.id, {title:'Forbidden Lands Gamemasters Guide',category:'Rules',visibility:'GM Only'},'Forbidden_Lands_Gamemasters_Guide_5th_printing.r.pdf',new ReadableStream({start(c){c.enqueue(bytes);c.close();}}));
    await library.index(f.id,doc.document.id);
    new SqliteMapStore(f.repo).import({source:{name:'Isolated world initialization geography',checksum:'world-73-test'},edges:[['V09','W08'],['W08','X09']],hexes:[
      {coordinate:'V09',column:21,row:4,terrain:'Dark Forest',region:'Ravenland',printedFeatures:[],waterways:[],routes:[]},
      {coordinate:'W08',column:22,row:3,terrain:'Plains',region:'Ravenland',printedFeatures:['Village'],waterways:[],routes:[]},
      {coordinate:'X09',column:23,row:4,terrain:'Forest',region:'Ravenland',printedFeatures:['Village - Oakwatch'],waterways:[],routes:[]},
      {coordinate:'Y08',column:24,row:3,terrain:'Hills',region:'Ravenland',printedFeatures:[],waterways:[],routes:[]},
      {coordinate:'Z09',column:25,row:4,terrain:'Lake',region:'Ravenland',printedFeatures:['Village - Invalid lake village'],waterways:[],routes:[]},
    ]},true);
    if(realMapDatabase){
      const source=new DatabaseSync(realMapDatabase,{readOnly:true});
      try {
        const hexes=source.prepare('SELECT public_data FROM geography_hexes ORDER BY coordinate').all().map(r=>JSON.parse(String(r.public_data)));
        const meta=JSON.parse(String(source.prepare("SELECT value FROM geography_meta WHERE key='source'").get()!.value));
        new SqliteMapStore(f.repo).import({source:meta,hexes,edges:source.prepare('SELECT from_hex,to_hex FROM geography_edges').all().map(r=>[String(r.from_hex),String(r.to_hex)])},true);
        const calibration=source.prepare("SELECT value FROM geography_meta WHERE key='calibration'").get();
        if(calibration)f.repo.db.prepare("INSERT INTO geography_meta VALUES ('calibration',?)").run(calibration.value as string);
        for(const row of source.prepare('SELECT * FROM starting_villages').all())f.repo.db.prepare('INSERT INTO starting_villages VALUES (?,?,?,?,?,?)').run(row.id,row.name,row.hex,row.map_checksum,row.evidence,row.verified_at);
      }finally{source.close();}
    }
    const command = (text:string) => ({campaignId:f.id,actorId:f.actor,runId:testRun(f.repo,f.id)!.id,operationId:randomUUID(),text});
    return {...f,command};
  } catch(e) {f.close();throw e;}
}
