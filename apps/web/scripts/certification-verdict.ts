/**
 * `pnpm certification:verdict` (JOV-17789). Dry run: prints each Golden Path
 * door's certification verdict with its reasons. Read-only.
 *
 *   --ledger <file>  read a ledger JSON export instead of the database
 *   --json           print the verdicts as JSON
 */
import { readFileSync } from 'node:fs';
import { CERTIFICATION_SPECS } from '@/lib/certification/spec';
import {
  certificationVerdict,
  formatCertificationVerdict,
} from '@/lib/certification/verdict';
import {
  type ProdGoldenPathLedger,
  parseProdGoldenPathLedger,
  readProdGoldenPathLedger,
} from '@/lib/ovie/certifications/prod-golden-path-ledger';

function flag(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : (process.argv[i + 1] ?? null);
}

async function loadLedger(): Promise<ProdGoldenPathLedger | null> {
  const file = flag('--ledger');
  if (file) return parseProdGoldenPathLedger(readFileSync(file, 'utf8'));
  const { postgresRecordBackend } = await import(
    '@/lib/ovie/mcp/postgres-backend'
  );
  return readProdGoldenPathLedger(postgresRecordBackend());
}

async function main(): Promise<number> {
  const ledger = await loadLedger();
  const verdicts = CERTIFICATION_SPECS.map(spec =>
    certificationVerdict(spec.capabilityId, ledger)
  );
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(verdicts, null, 2));
    return 0;
  }
  for (const verdict of verdicts)
    console.log(formatCertificationVerdict(verdict));
  const certified = verdicts.filter(v => v.certified).length;
  console.log(`\n${certified}/${verdicts.length} doors certified`);
  return 0;
}

main().then(
  code => process.exit(code),
  error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
);
