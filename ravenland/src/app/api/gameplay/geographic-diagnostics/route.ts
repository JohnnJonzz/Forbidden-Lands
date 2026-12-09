import { readProfile, requireProfile } from '@/server/gameplay/profile';
import { SqliteCampaignRepository } from '@/server/sqlite';
import { gameplayPrincipal } from '@/server/character-access';
import { tableGM } from '@/server/narrative/authority';
import { geographicDiagnostic } from '@/server/geography/diagnostics';
import { GEOGRAPHIC_VALIDATOR_VERSION } from '@/server/geography/features';
export const runtime = 'nodejs';
export async function GET(request: Request) {
    let repo: SqliteCampaignRepository | undefined;
    try {
        const q = new URL(request.url).searchParams, p = readProfile();
        repo = new SqliteCampaignRepository(p.database, { readOnly: true });
        requireProfile(repo);
        const id = q.get('campaignId') ?? p.campaignId, record = repo.get(id);
        if (!record)
            throw Error('Campaign not found.');
        const actor = q.get('actorId') ?? record.session.characters[0].id, principal = gameplayPrincipal(request, id, actor);
        if (!principal?.grants.some(g => g.campaignId === id) || !tableGM(repo, id, principal).isTableGM)
            throw Error('Actual Table GM access is required.');
        repo.db.exec('BEGIN');
        const report = geographicDiagnostic(repo, id, { hex: q.get('hex') ?? undefined, query: q.get('query') ?? undefined, npc: q.get('npc') ?? undefined, turn: q.get('turn') ?? undefined });
        repo.db.exec('COMMIT');
        return Response.json({ ...report, runtime: { loadedValidatorVersion: GEOGRAPHIC_VALIDATOR_VERSION, pid: process.pid, codeDirectory: process.cwd(), profile: p.root } }, { headers: { 'Cache-Control': 'no-store' } });
    }
    catch (e) {
        return Response.json({ error: (e as Error).message }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    }
    finally {
        repo?.close();
    }
}
