import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync, writeFileSync, unlinkSync, mkdirSync, utimesSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { FileSourcebookStorage } from "../src/server/sourcebooks/storage";
import { execFileSync } from "node:child_process";
import { recoveryFixture } from "./library-recovery-fixture";
import {
  previewRecovery,
  importRecovery,
  verifyRecovery,
} from "../src/server/library-recovery/recovery";
import { inventory, fileHash } from "../src/server/library-recovery/discovery";
import { sharedRules } from "../src/server/sourcebooks/shared-gm";
import { converse } from "../src/server/gameplay/conversation";
import { gameplayView } from "../src/server/gameplay/service";
import { SourcebookLibrary } from "../src/server/sourcebooks/library";
import { CompendiumStore } from "../src/server/compendium/store";
import { retrieveRules } from "../src/server/sourcebooks/retrieval";
import { SqliteCampaignRepository } from "../src/server/sqlite";

test("read-only inventory and preview identify real saved PDFs, curated metadata and missing content without modifying either campaign", async () => {
  const f = await recoveryFixture();
  try {
    const before = f.repo.get(f.id),
      old = f.old.repo.get(f.old.id),
      sourceHash = fileHash(f.old.p.database),
      result = inventory(f.old.p.root),
      plan = previewRecovery(f.options);
    assert.ok(result.databases[0].curated === 2);
    assert.equal(
      JSON.stringify(result).includes("HIDDEN_RECOVERY_GM_MARKER"),
      false,
    );
    assert.equal(plan.items.length, 3);
    assert.equal(
      plan.items.find((i) => i.sourceId === f.rule.id)!.applicable,
      false,
    );
    assert.equal(plan.totals.import, 3);
    assert.equal(fileHash(f.old.p.database), sourceHash);
    assert.deepEqual(f.repo.get(f.id), before);
    assert.deepEqual(f.old.repo.get(f.old.id), old);
  } finally {
    f.close();
  }
});
test("reviewed import preserves PDF hash/pages/chunk IDs and curated sections/metadata, keeps shared canonical records, replays once and leaves Sandbox data unchanged", async () => {
  const f = await recoveryFixture();
  try {
    const sandbox=f.repo.get(f.id)!.session;
    sandbox.messages.push({id:randomUUID(),role:'player',author:'Sandbox player',text:'Retain this existing sandbox conversation.'});
    sandbox.journal.push({id:randomUUID(),title:'Existing sandbox Journal',text:'Retain the previously recorded discovery.'});
    sandbox.characters[0].sheet!['attr-strength']='2';sandbox.characters[0].sheet!['cond-cold']=true;sandbox.campaign.weather='Existing manually established weather';
    const {writeStationarySession}=await import('../src/server/gameplay/completion');f.repo.db.exec('BEGIN');writeStationarySession(f.repo,f.id,sandbox);f.repo.db.exec('COMMIT');
    const plan = previewRecovery({ ...f.options, activateHouseRules: true }),
      before = structuredClone(f.repo.get(f.id)),
      old = structuredClone(f.old.repo.get(f.old.id)),
      backup = await f.backup(),
      report = await importRecovery(plan, plan.reviewHash, backup);
    assert.equal(report.records.length, 3);
    assert.deepEqual(f.repo.get(f.id), before);
    assert.deepEqual(f.old.repo.get(f.old.id), old);
    assert.equal(
      (await importRecovery(plan, plan.reviewHash, backup)).replayed,
      true,
    );
    const pdf = plan.items.find((i) => i.kind === "pdf")!,
      original = f.old.repo.db
        .prepare(
          "SELECT id,start_page,end_page FROM source_chunks WHERE document_id=? ORDER BY sequence",
        )
        .all(pdf.sourceId),
      copied = f.repo.db
        .prepare(
          "SELECT id,start_page,end_page FROM source_chunks WHERE document_id=? ORDER BY sequence",
        )
        .all(pdf.destinationId);
    assert.deepEqual(copied, original);
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM shared_sourcebooks").get()!.n,
      1,
    );
    const restored = new CompendiumStore(f.repo).get(f.id, f.rule.id, "player");
    assert.equal(restored.body, f.rule.body);
    assert.deepEqual(restored.tags, f.rule.tags);
    assert.equal(restored.sourceReference, f.rule.sourceReference);
    const verification = verifyRecovery(f.p.root);
    assert.equal(verification.pdfs[0].asset!.valid, true);
    assert.equal(verification.pdfs[0].chunks, original.length);
    const rules = sharedRules(
      f.repo,
      f.id,
      "How does pushing a roll work?",
      f.actor,
      f.principal,
    );
    assert.equal(rules.references[0].documentId, f.rule.id);
    assert.equal(rules.references[0].overrideApplicable, true);
    assert.equal(
      JSON.stringify(rules).includes("HIDDEN_RECOVERY_GM_MARKER"),
      false,
    );
    const reopened = new SqliteCampaignRepository(f.p.database, {
      readOnly: true,
    });
    try {
      assert.ok(
        sharedRules(
          reopened,
          f.id,
          "What are the rules for recovering from Cold?",
          f.actor,
          f.principal,
        ).references.some((x) => x.page !== null),
      );
    } finally {
      reopened.close();
    }
    const again = previewRecovery({ ...f.options, activateHouseRules: true });
    assert.equal(again.totals.import, 0);
    assert.equal(again.totals.reuse, 3);
  } finally {
    f.close();
  }
});
test("imported unapproved house rules stay browsable but cannot override ordinary AI rulings", async () => {
  const f = await recoveryFixture();
  try {
    const plan = previewRecovery(f.options),
      backup = await f.backup();
    await importRecovery(plan, plan.reviewHash, backup);
    const store = new CompendiumStore(f.repo);
    assert.equal(store.get(f.id, f.rule.id, "player").applicable, false);
    assert.equal(
      store.search({ campaignId: f.id, query: "coppermoon" }, "player").length,
      0,
    );
    assert.ok(
      store.search(
        { campaignId: f.id, query: "coppermoon" },
        "player",
        20,
        true,
      ).length > 0,
    );
    assert.equal(
      sharedRules(
        f.repo,
        f.id,
        "How does pushing a roll work?",
        f.actor,
        f.principal,
      ).references.some((x) => x.documentId === f.rule.id),
      false,
    );
  } finally {
    f.close();
  }
});
test("source/target drift, missing files, corrupt hashes and unreviewed plans fail safely without changing campaign state", async () => {
  const f = await recoveryFixture();
  try {
    const plan = previewRecovery(f.options),
      backup = await f.backup(),
      before = structuredClone(f.repo.get(f.id));
    await assert.rejects(
      () => importRecovery(plan, "0".repeat(64), backup),
      /exact reviewHash/,
    );
    f.old.repo.db
      .prepare("UPDATE curated_rules SET description=? WHERE id=?")
      .run("Changed after preview", f.rule.id);
    await assert.rejects(
      () => importRecovery(plan, plan.reviewHash, backup),
      /changed since preview/,
    );
    assert.deepEqual(f.repo.get(f.id), before);
    const row = f.old.repo.db
      .prepare("SELECT storage_key FROM source_documents")
      .get()!;
    writeFileSync(
      join(f.old.p.sourcebooks, String(row.storage_key)),
      "corrupt",
    );
    const damaged = previewRecovery(f.options);
    assert.equal(damaged.totals.unrecoverable, 1);
    assert.match(damaged.items.find((x) => x.kind === "pdf")!.error, /SHA-256/);
    assert.equal(damaged.totals.import, 2);
  } finally {
    f.close();
  }
});
test("ordinary AI GM requests use the recovered original PDF evidence and cite only supplied pages without creating a procedure", async () => {
  const f = await recoveryFixture();
  try {
    const plan = previewRecovery({ ...f.options, activateHouseRules: true });
    await importRecovery(plan, plan.reviewHash, await f.backup());
    const v = gameplayView(f.repo, f.id, f.actor, f.principal, f.file),
      input =
        "What does the original Forbidden Lands Player's Handbook say about recovering from Cold?";
    let packet: any;
    const result = await converse(
      f.repo,
      {
        campaignId: f.id,
        actorId: f.actor,
        operationId: randomUUID(),
        runId: v.run!.id,
        type: "declare",
        text: input,
        campaignRevision: v.campaignRevision,
        activityRevision: null,
      },
      f.principal,
      f.file,
      async (c) => {
        packet = c;
        const page = packet.references.find((r: any) => r.page !== null);
        return {
          text:
            "Use warmth before Cold recovery. Source: " +
            page.title +
            ", physical PDF p. " +
            page.page +
            ".",
        };
      },
    );
    assert.equal(packet.input, input);
    assert.ok(packet.references.length > 0);
    assert.ok(packet.references.every((r: any) => r.sourceType === "pdf"));
    assert.match(packet.rulesPolicy, /Only these IDs\/pages|Only these IDs/);
    assert.ok(
      packet.references.some(
        (r: any) =>
          r.page === 116 &&
          /cold/i.test(r.text) &&
          /warm/i.test(r.text) &&
          /recover/i.test(r.text),
      ),
    );
    assert.match(result.text, /physical PDF p\./);
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_activities").get()!.n,
      0,
    );
  } finally {
    f.close();
  }
});
test("actual Windows-compatible npm preview/import/verify entrypoints accept a reviewed plan and never require document re-upload", async () => {
  const f = await recoveryFixture();
  try {
    const npm = process.platform === "win32" ? "npm.cmd" : "npm",
      output = join(f.root, "preview.json"),
      run = (args: string[]) =>
        execFileSync(npm, ["run", "library:recovery", "--", ...args], {
          cwd: process.cwd(),
          encoding: "utf8",
        });
    run([
      "preview",
      "--database",
      f.options.database,
      "--sourcebooks",
      f.options.sourcebooks,
      "--source-campaign",
      f.old.id,
      "--directory",
      f.p.root,
      "--output",
      output,
    ]);
    const plan = JSON.parse(readFileSync(output, "utf8"));
    const backup = await f.backup();
    run([
      "import",
      "--plan",
      output,
      "--confirm",
      plan.reviewHash,
      "--backup",
      backup,
      "--quiesced",
      "--output",
      join(f.root, "import.json"),
    ]);
    run([
      "verify",
      "--directory",
      f.p.root,
      "--output",
      join(f.root, "verify.json"),
    ]);
    assert.equal(
      JSON.parse(readFileSync(join(f.root, "verify.json"), "utf8")).pdfs.length,
      1,
    );
  } finally {
    f.close();
  }
});

test("ID collisions receive a stable mapping and never replace a different existing custom rule", async () => {
  const f = await recoveryFixture();
  try {
    const row = f.old.repo.db
        .prepare("SELECT * FROM curated_rules WHERE id=?")
        .get(f.rule.id)!,
      copy = {
        ...row,
        campaign_id: f.id,
        body: "# A different rule\n\nExisting sandbox custom content.",
      },
      cols = Object.keys(copy);
    f.repo.db
      .prepare(
        `INSERT INTO curated_rules (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`,
      )
      .run(...Object.values(copy));
    const plan = previewRecovery(f.options),
      item = plan.items.find((x) => x.sourceId === f.rule.id)!;
    assert.notEqual(item.destinationId, f.rule.id);
    assert.equal(
      previewRecovery(f.options).items.find((x) => x.sourceId === f.rule.id)!
        .destinationId,
      item.destinationId,
    );
    await importRecovery(plan, plan.reviewHash, await f.backup());
    assert.equal(
      f.repo.db
        .prepare("SELECT body FROM curated_rules WHERE id=?")
        .get(f.rule.id)!.body,
      copy.body,
    );
    assert.equal(
      f.repo.db
        .prepare("SELECT body FROM curated_rules WHERE id=?")
        .get(item.destinationId)!.body,
      f.rule.body,
    );
  } finally {
    f.close();
  }
});
test("missing derived indexes are rebuilt from retained originals while complete source sections keep their identities", async () => {
  const f = await recoveryFixture();
  try {
    f.old.repo.db.exec(
      "DELETE FROM source_chunks;DELETE FROM curated_rule_sections;",
    );
    const plan = previewRecovery(f.options);
    assert.ok(plan.items.every((x) => x.reindex));
    const report = await importRecovery(
      plan,
      plan.reviewHash,
      await f.backup(),
    );
    assert.equal(
      report.records.find((r: any) => r.kind === "pdf").indexResult.status,
      "Indexed",
    );
    const verified = verifyRecovery(f.p.root);
    assert.ok(Number(verified.pdfs[0].chunks) > 0);
    assert.equal(verified.pdfs[0].fullTextIndex.missing, 0);
    assert.ok(verified.curated.every((r) => r.fullTextIndex.missing === 0));
  } finally {
    f.close();
  }
});
test("an import transaction failure removes only its newly copied PDF and leaves Sandbox state and library records intact", async () => {
  const f = await recoveryFixture();
  try {
    f.repo.db.exec(
      "CREATE TRIGGER recovery_test_abort BEFORE INSERT ON curated_rule_sections BEGIN SELECT RAISE(ABORT,'synthetic rollback check'); END",
    );
    const plan = previewRecovery(f.options),
      snapshot = structuredClone(f.repo.get(f.id));
    const backup = await f.backup();
    await assert.rejects(
      () => importRecovery(plan, plan.reviewHash, backup),
      /synthetic rollback check/,
    );
    assert.deepEqual(f.repo.get(f.id), snapshot);
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM source_documents").get()!.n,
      0,
    );
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM library_recovery_jobs").get()!
        .n,
      0,
    );
    assert.equal(verifyRecovery(f.p.root).pdfs.length, 0);
  } finally {
    f.close();
  }
});

test("missing canonical PDF bytes are recovered from a verified legacy asset without duplicating its document or index", async () => {
  const f = await recoveryFixture();
  try {
    let plan = previewRecovery(f.options);
    await importRecovery(plan, plan.reviewHash, await f.backup());
    const row = f.repo.db.prepare("SELECT * FROM source_documents").get()!,
      originalChunks = f.repo.db
        .prepare("SELECT id FROM source_chunks ORDER BY id")
        .all();
    unlinkSync(join(f.p.sourcebooks, String(row.storage_key)));
    plan = previewRecovery(f.options);
    assert.equal(plan.totals.repairAssets, 1);
    const { backupCampaign } = await import("../scripts/phase7-backup");
    const backup = join(f.root, "repair-backup");
    await backupCampaign({
      database: f.p.database,
      output: backup,
      assets: {
        images: f.p.images,
        sourcebooks: f.p.sourcebooks,
        manifest: f.file,
      },
      quiesced: true,
    });
    await importRecovery(plan, plan.reviewHash, backup);
    assert.equal(verifyRecovery(f.p.root).pdfs[0].asset!.valid, true);
    assert.deepEqual(
      f.repo.db.prepare("SELECT id FROM source_chunks ORDER BY id").all(),
      originalChunks,
    );
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM source_documents").get()!.n,
      1,
    );
  } finally {
    f.close();
  }
});
test("future clean profiles retain curated library sections and metadata as inactive house-rule references instead of dropping them", async () => {
  const f = await recoveryFixture();
  try {
    const { createCleanCampaign } = await import("../scripts/phase7-clean"),
      report = await createCleanCampaign(
        f.old.p.root,
        join(f.root, "another-clean"),
        join(f.root, "another-clean-backup"),
      ),
      repo = new SqliteCampaignRepository(
        join(f.root, "another-clean", "campaign.sqlite"),
        { readOnly: true },
      );
    try {
      assert.equal(report.curatedDocuments, 2);
      assert.equal(
        new CompendiumStore(repo).get(report.campaignId, f.rule.id, "player")
          .applicable,
        false,
      );
      assert.equal(repo.get(report.campaignId)!.session.messages.length, 0);
      assert.equal(repo.get(report.campaignId)!.session.journal.length, 0);
      assert.equal(
        repo.db.prepare("SELECT COUNT(*) n FROM campaign_memories").get()!.n,
        0,
      );
    } finally {
      repo.close();
    }
  } finally {
    f.close();
  }
});

test("an unchanged stopped backup with Windows hash paths imports without a false asset change", async () => {
  const f = await recoveryFixture();
  try {
    mkdirSync(join(f.p.images, "nested images"));
    writeFileSync(join(f.p.images, "nested images", "watch scene.png"), "unchanged nested image bytes");
    writeFileSync(join(f.p.images, "existing-image.png"), "unchanged image bytes");
    const oldLibrary = new SourcebookLibrary(f.old.repo, new FileSourcebookStorage(f.old.p.sourcebooks));
    const targetLibrary = new SourcebookLibrary(f.repo, new FileSourcebookStorage(f.p.sourcebooks));
    const {pdf} = createRequire(import.meta.url)("./fixtures/sourcebook-pdf.cjs");
    const stream = (bytes: Buffer) => new ReadableStream<Uint8Array>({start(c){c.enqueue(bytes);c.close();}});
    // Match the reported counts without inventing the user's unavailable books:
    // one genuine original Handbook and two clearly synthetic indexed PDFs.
    for (let n=1;n<=2;n++) {
      const bytes=pdf([["Synthetic recovery PDF " + n, "Coppermoon backup acceptance reference " + n]]);
      const doc=await oldLibrary.upload(f.old.id,{title:"Synthetic recovery PDF " + n,category:"Rules",visibility:"Public Rules"},"synthetic.pdf",stream(bytes));
      await oldLibrary.index(f.old.id,doc.document.id);
    }
    const original=f.old.repo.db.prepare("SELECT * FROM source_documents WHERE title LIKE '%Handbook%'").get()!;
    const reused=await targetLibrary.upload(f.id,{title:String(original.title),category:"Rules",visibility:"Public Rules"},"handbook.pdf",stream(readFileSync(join(f.old.p.sourcebooks,String(original.storage_key)))));
    await targetLibrary.index(f.id,reused.document.id);
    const store=new CompendiumStore(f.old.repo);
    for(let n=0;n<24;n++) store.save(f.old.id,{title:"Synthetic recovery reference " + n,topic:"Other",documentType:"Official Rules Summary",visibility:"Player Visible",body:"# Coppermoon recovery reference\n\nSynthetic searchable acceptance entry " + n,sourceReference:"Synthetic test fixture",overrideScope:""});
    const sandbox=f.repo.get(f.id)!.session;
    sandbox.messages.push({id:randomUUID(),role:"player",author:"Existing player",text:"Preserve this saved conversation."});
    sandbox.journal.push({id:randomUUID(),title:"Existing Journal",text:"Preserve this entry."});
    f.repo.update(f.id,f.repo.get(f.id)!.revision,sandbox);
    const plan = previewRecovery(f.options), before = structuredClone(f.repo.get(f.id));
    assert.equal(plan.totals.import,28); assert.equal(plan.totals.reuse,1); assert.equal(plan.totals.unrecoverable,0);
    const protectedRows=()=>Object.fromEntries(f.repo.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>String(r.name)).filter(name=>/^(campaigns|campaign_memories|memory_history|image_assets|campaign_images|shared_images|geography_hexes|geography_edges|phase7_.*)$/.test(name)).map(name=>[name,f.repo.db.prepare(`SELECT * FROM "${name}"`).all()]));
    const protectedBefore=protectedRows();
    const imageHash=fileHash(join(f.p.images,"existing-image.png"));
    const backup=join(f.root,"Windows stopped backup with spaces");
    const npm=process.platform === "win32" ? "npm.cmd" : "npm";
    const run=(script:string,args:string[])=>execFileSync(npm,["run",script,"--",...args],{cwd:process.cwd(),encoding:"utf8"});
    run("phase7:backup",["--directory",f.p.root,"--output",backup,"--quiesced"]);
    const filename=join(backup,"backup-manifest.json");
    const manifest = JSON.parse(readFileSync(filename, "utf8"));
    // Exact key encoding emitted by the real backup writer on Windows.
    assert.ok(Object.keys(manifest.hashes).every(key=>!key.includes("\\")));
    manifest.hashes = Object.fromEntries(Object.entries(manifest.hashes).map(([key, value]) => [key.replaceAll("/", "\\"), value]));
    // The pre-fix comparison sees zero saved images despite the intact backup.
    assert.equal(Object.keys(manifest.hashes).filter(key=>key.startsWith("images/")).length,0);
    assert.ok(Object.keys(manifest.hashes).some(key=>key.startsWith("images\\")));
    writeFileSync(filename, JSON.stringify(manifest));
    // Content checks must tolerate timestamp-only changes from copying/Windows.
    utimesSync(join(f.p.images,"existing-image.png"),new Date(),new Date());
    const planFile=join(f.root,"reviewed full plan.json"),reportFile=join(f.root,"full import.json");
    writeFileSync(planFile,JSON.stringify(plan));
    run("library:recovery",["import","--plan",planFile,"--confirm",plan.reviewHash,"--backup",backup,"--quiesced","--output",reportFile]);
    assert.equal(JSON.parse(readFileSync(reportFile,"utf8")).records.length,29);
    assert.deepEqual(f.repo.get(f.id), before);
    assert.equal(fileHash(join(f.p.images,"existing-image.png")),imageHash);
    assert.deepEqual(protectedRows(),protectedBefore);
    const verified=verifyRecovery(f.p.root);
    assert.equal(verified.pdfs.length,3); assert.equal(verified.curated.length,26);
    for(const doc of verified.pdfs){assert.equal(doc.status,"Indexed");assert.equal(doc.asset!.valid,true);assert.equal(doc.fullTextIndex.missing,0);assert.ok(doc.fullTextIndex.searchable>0);}
    for(const doc of verified.curated){assert.equal(doc.fullTextIndex.missing,0);assert.ok(doc.fullTextIndex.searchable>0);}
    assert.ok(targetLibrary.search({campaignId:f.id,query:"Coppermoon"},"admin").length>0);
    assert.equal((await importRecovery(plan, plan.reviewHash, backup)).replayed, true);
    assert.equal(previewRecovery(f.options).totals.import,0);
  } finally { f.close(); }
});

test("backup validation identifies changed, missing, added and corrupt assets and refuses unsafe manifest paths", async () => {
  const f = await recoveryFixture();
  try {
    const asset=join(f.p.images,"retained.png"); writeFileSync(asset,"before");
    const plan=previewRecovery(f.options), backup=await f.backup();
    const filename=join(backup,"backup-manifest.json"), saved=readFileSync(filename,"utf8");
    const before=structuredClone(f.repo.get(f.id)), expected=fileHash(asset);
    writeFileSync(asset,"changed"); const actual=fileHash(asset);
    await assert.rejects(importRecovery(plan,plan.reviewHash,backup),(e:Error)=>e.message.includes(asset)&&e.message.includes(expected)&&e.message.includes(actual));
    unlinkSync(asset);
    await assert.rejects(importRecovery(plan,plan.reviewHash,backup),(e:Error)=>e.message.includes(asset)&&e.message.includes(expected)&&e.message.includes("actual SHA-256 missing"));
    writeFileSync(asset,"before"); const added=join(f.p.images,"unexpected.tmp");writeFileSync(added,"new transient bytes");
    await assert.rejects(importRecovery(plan,plan.reviewHash,backup),(e:Error)=>e.message.includes(added)&&e.message.includes("not in backup")&&e.message.includes(fileHash(added)));
    unlinkSync(added);
    const backed=join(backup,"images","retained.png");writeFileSync(backed,"corrupt");
    await assert.rejects(importRecovery(plan,plan.reviewHash,backup),(e:Error)=>e.message.includes(backed)&&e.message.includes(expected)&&e.message.includes(fileHash(backed)));
    writeFileSync(backed,"before");
    for(const unsafe of ["../outside","images/../outside","C:\\outside","/absolute","images//empty"]){
      const manifest=JSON.parse(saved);manifest.hashes[unsafe]=expected;writeFileSync(filename,JSON.stringify(manifest));
      await assert.rejects(importRecovery(plan,plan.reviewHash,backup),/Invalid or duplicate backup asset path/);
    }
    const duplicate=JSON.parse(saved);duplicate.hashes["images\\retained.png"]=expected;writeFileSync(filename,JSON.stringify(duplicate));
    await assert.rejects(importRecovery(plan,plan.reviewHash,backup),/duplicate backup asset path/);
    writeFileSync(filename,saved);
    assert.deepEqual(f.repo.get(f.id),before);
    await importRecovery(plan,plan.reviewHash,backup);
  } finally {f.close();}
});
