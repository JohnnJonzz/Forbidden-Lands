import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { SqliteCampaignRepository } from '../sqlite';
import { SqliteMemoryRepository } from '../ai/memory';
import { simpleMode } from '../gameplay/simple-mode';
import { geographicContext, geographicDisclosureConflict } from './context';
import { geographicSourceAudit, geographicNpcSpeech, GEOGRAPHIC_VALIDATOR_VERSION } from './features';
export function geographicCodeFingerprint(directory = process.cwd()) {
    const original = ['791d57c576ec6bc62a54ece8b0b9ad7f2af20914dbbeaa076fea2ae3af8ff285', '01899d2422f4215625e28f109503d4c6e58f434236aec4cdc7c2e083f869bb32', '72ac07bb352c72111d77a86cf9568b94667f34e1d0e96e2fe8c6d7838a50c7bb'];
    const files = ['src/server/geography/features.ts', 'src/server/gameplay/shared-play.ts', 'src/server/gameplay/shared-provider.ts'].map(path => { try {
        const bytes = readFileSync(join(directory, path));
        return { path, sha256: createHash('sha256').update(bytes).digest('hex') };
    }
    catch {
        return { path, sha256: null };
    } });
    return { directory: resolve(directory), scope: 'Files on disk, not proof that a server loaded them.', diskMatchesOriginal742a805a794: files.every((file, index) => file.sha256 === original[index]), files };
}
// Caller must open the repository read-only and authorize any HTTP access before invoking.
export function geographicDiagnostic(repo: SqliteCampaignRepository, id: string, options: {
    hex?: string;
    query?: string;
    npc?: string;
    turn?: string;
    codeDirectory?: string;
} = {}) {
    const r = repo.get(id);
    if (!r)
        throw Error('Campaign not found.');
    const query = options.query ?? 'creek', hex = options.hex ?? r.session.campaign.hex, npc = options.npc ?? 'Elda', s = r.session;
    const matches = (text: string) => text.toLowerCase().includes(query.toLowerCase());
    const seen = new Set([hex]);
    let front = [hex];
    for (let n = 0; n < 2; n++) {
        front = front.flatMap(from => repo.db.prepare('SELECT to_hex FROM geography_edges WHERE from_hex=? ORDER BY to_hex').all(from).map(row => String(row.to_hex))).filter(h => !seen.has(h));
        for (const h of front)
            seen.add(h);
    }
    const map = [...seen].sort().flatMap(coordinate => { const row = repo.db.prepare('SELECT public_data FROM geography_hexes WHERE coordinate=?').get(coordinate); return row ? [JSON.parse(String(row.public_data))] : []; });
    const batches = repo.db.prepare('SELECT id,status,text,packet_json,model_calls FROM phase7_shared_batches WHERE campaign_id=? ORDER BY rowid DESC').all(id);
    const matching = batches.filter(row => matches(String(row.text)) || matches(String(JSON.parse(String(row.packet_json)).input ?? '')) || (JSON.parse(String(row.packet_json)).geographicValidation?.subjectTerms ?? []).some((term: string) => matches(term)));
    const selected = options.turn && options.turn !== 'last' ? batches.find(row => row.id === options.turn) : matching[0];
    const packet = selected ? JSON.parse(String(selected.packet_json)) : null;
    const memories = new SqliteMemoryRepository(repo).list(id, false).filter(m => matches(m.title + ' ' + m.summary) || m.title.toLowerCase().includes(npc.toLowerCase()));
    return { format: 'ravenland-geographic-diagnostic-v1', readOnly: true, code: geographicCodeFingerprint(options.codeDirectory), validatorVersionOfDiagnostic: GEOGRAPHIC_VALIDATOR_VERSION,
        campaign: { id, name: s.campaign.name, revision: r.revision, hex: s.campaign.hex, date: s.campaign.date, quarter: s.campaign.quarter, simplifiedMode: simpleMode(repo, id) }, query: { feature: query, npc, anchorHex: hex },
        map: { radius: 2, basis: 'Actual stored directed edges; no coordinate arithmetic.', records: map, edges: [...seen].flatMap(from => repo.db.prepare('SELECT from_hex,to_hex FROM geography_edges WHERE from_hex=? ORDER BY to_hex').all(from)) },
        originalNpcSpeech: geographicNpcSpeech(repo, id, npc, query),
        historicalRecords: { policy: 'AI summaries, copied Journal text and prior narration are not independent map/NPC evidence.', memories: memories.slice(0, 30), memoriesTruncated: memories.length > 30, journal: s.journal.filter(j => j.knowledge?.visibility !== 'GM Only' && matches(j.title + ' ' + j.text)).slice(-20), chat: s.messages.filter(m => matches(m.text) || m.text.toLowerCase().includes(npc.toLowerCase())).slice(-30) },
        recentMatchingTurns: matching.slice(0, 20).map(row => ({ id: row.id, status: row.status, text: String(row.text).slice(0, 240), modelCalls: row.model_calls })),
        selectedTurn: selected ? { id: selected.id, status: selected.status, input: packet.input, reply: String(selected.text), providerError: packet.providerError ?? null, journeyReceipt: packet.journey ?? null, journeyTransition: packet.journeyTransition ?? null, compositionValidation: packet.compositionValidation ?? null, presentationRecovery: packet.presentationRecovery ?? null, presentationRecoveryDiagnostics: packet.presentationRecoveryDiagnostics ?? null, providerDiagnostics: packet.providerDiagnostics ?? null, geographicValidation: packet.geographicValidation ?? null, sourceEvidenceStatus: packet.geographicValidation ? 'Recorded public geographic projection prepared for runSharedGM; provider diagnostics indicate whether a call was attempted/succeeded. Omitted fields are listed.' : 'NOT RECORDED by the old code. Neither original context nor claim-metadata presence can be reconstructed from current data.', currentValidatorResult: packet.presentationRecovery ? 'Provider reply rejected; a separate evidence-grounded application explanation was saved. See providerError and presentationRecovery.' : selected.status === 'complete' ? geographicDisclosureConflict(repo, id, { text: String(selected.text) }, packet.input ?? '') : 'Not rerun: saved text is a service error, not the rejected provider reply.' } : null,
        currentStateEvidence: { label: 'CURRENT read-only reconstruction, not the historical model request.', sourceAudit: geographicSourceAudit(repo, id, query, [...seen]), projection: geographicContext(repo, id, { query }) },
        limitations: ['This report does not read Ravenland_Campaign_Master.xlsx or prove its contents were imported.', 'An old turn without geographicValidation has unknown original model context and claim metadata.', 'CLI file fingerprints do not identify a running server; the authenticated endpoint reports its loaded version/process separately.'] };
}
