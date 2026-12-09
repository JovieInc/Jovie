import { spawnSync } from 'node:child_process';
import {
  domFreeTestFilesNotInNodeList,
  expandedNodeFiles,
} from '../tests/node-environment-dom-scan';

export type VerifyBatchRunner = (files: string[]) => boolean;

export function resolveVerifyCandidates(
  args: string[],
  webRoot: string,
  nodeEntries: string[]
): string[] {
  let candidates: string[];
  if (args[0] === '--scan-lib') {
    candidates = domFreeTestFilesNotInNodeList(webRoot, nodeEntries).filter(p =>
      p.startsWith('lib/')
    );
  } else if (args[0] === '--scan-all') {
    candidates = domFreeTestFilesNotInNodeList(webRoot, nodeEntries);
  } else {
    candidates = args;
  }

  const nodeSet = new Set(expandedNodeFiles(webRoot, nodeEntries));
  return candidates.filter(f => !nodeSet.has(f));
}

export function runVerifyBatch(
  files: string[],
  webRoot: string,
  runBatch: VerifyBatchRunner = files => defaultRunBatch(files, webRoot)
): boolean {
  if (!files.length) return true;
  return runBatch(files);
}

export function defaultRunBatch(files: string[], webRoot: string): boolean {
  const result = spawnSync(
    'pnpm',
    [
      'exec',
      'vitest',
      'run',
      '--config=vitest.config.node-probe.mts',
      '--pool=forks',
      '--maxWorkers=2',
      ...files,
    ],
    { cwd: webRoot, stdio: 'inherit', env: { ...process.env, CI: 'true' } }
  );
  return result.status === 0;
}

export function verifyCandidatesInBatches(
  candidates: string[],
  webRoot: string,
  options?: { batchSize?: number; runBatch?: VerifyBatchRunner }
): { failed: number } {
  const batchSize = options?.batchSize ?? 40;
  const runBatch =
    options?.runBatch ?? ((files: string[]) => defaultRunBatch(files, webRoot));
  let failed = 0;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    if (!runBatch(batch)) {
      failed += batch.length;
    }
  }
  return { failed };
}
