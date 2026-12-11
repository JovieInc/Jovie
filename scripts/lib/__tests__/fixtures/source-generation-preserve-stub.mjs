/**
 * Fixture stub for `scripts/lib/source-generation-preserve.mjs` (TIM-210).
 *
 * The source-guard fixture exercises the merged-guard transaction, not the
 * same-shard generation optimization, and its workspace is a stub repo without
 * a real dependency generation. Reporting `captured=false` / `restored=false`
 * keeps the workflow on the reinstall path, so the fixture keeps proving the
 * guard transaction exactly as before while the step still resolves and runs.
 */
import { appendFileSync } from 'node:fs';

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    'captured=false\nrestored=false\nreason=fixture stub\n',
    'utf8'
  );
}
