import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readProfile, profileFile, requireProfile } from '../src/server/gameplay/profile';
import { SqliteCampaignRepository } from '../src/server/sqlite';
import { geographicDiagnostic } from '../src/server/geography/diagnostics';
export function diagnoseGeography(args: string[]) {
    const allowed = new Set(['--directory', '--hex', '--query', '--npc', '--turn', '--code-directory']), o: Record<string, string> = {};
    for (let n = 0; n < args.length; n += 2) {
        if (!allowed.has(args[n]) || !args[n + 1] || o[args[n]])
            throw Error('Use --directory PROFILE [--hex Q32] [--query creek] [--npc Elda] [--turn ID|last] [--code-directory INSTALLED_CODE].');
        o[args[n]] = args[n + 1];
    }
    if (!o['--directory'])
        throw Error('--directory is required.');
    const file = profileFile(resolve(o['--directory'])), p = readProfile(file), repo = new SqliteCampaignRepository(p.database, { readOnly: true });
    try {
        requireProfile(repo, file);
        repo.db.exec('BEGIN');
        const report = geographicDiagnostic(repo, p.campaignId, { hex: o['--hex'], query: o['--query'], npc: o['--npc'], turn: o['--turn'], codeDirectory: o['--code-directory'] });
        repo.db.exec('COMMIT');
        return report;
    }
    finally {
        repo.close();
    }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        console.log(JSON.stringify(diagnoseGeography(process.argv.slice(2)), null, 2));
    }
    catch (e) {
        console.error((e as Error).message);
        process.exitCode = 1;
    }
}
