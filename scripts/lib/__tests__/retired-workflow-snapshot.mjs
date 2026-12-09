import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

/** Last main revision that shipped D5 disabled workflows (JOV-17120). */
export const RETIRED_WORKFLOW_REF = 'cd28c7ec95557e2df280120ca05008563e072940';

/**
 * @param {string} repoRelativePath e.g. `.github/workflows/foo.yml`
 */
export function readRetiredWorkflow(repoRelativePath) {
  return execFileSync(
    'git',
    ['show', `${RETIRED_WORKFLOW_REF}:${repoRelativePath}`],
    { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 12 * 1024 * 1024 }
  );
}
