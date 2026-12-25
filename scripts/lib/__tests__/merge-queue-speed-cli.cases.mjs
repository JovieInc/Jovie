import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { formatBiomeJson } from '../format-biome-json.mjs';
import { digestBlock } from '../merge-queue-speed.mjs';

it('the real CLI writes a fresh receipt bound to its workflow run and attempt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'queue-speed-cli-'));
  try {
    const preload = join(dir, 'api-fixture.mjs');
    writeFileSync(
      preload,
      `import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
cp.execFileSync = (command,args) => {
 if (!args[0].endsWith('/packages/api-client/cli.ts') || !args.includes('--priority') || !args.includes('report')) throw new Error('unexpected command');
 if (args.some(a => a.endsWith('/rules/branches/main'))) return JSON.stringify([{type:'required_status_checks',parameters:{required_status_checks:[{context:'Fork PR Gate'}]}}]);
 return args.includes('graphql') ? JSON.stringify({data:{search:{nodes:[],pageInfo:{hasNextPage:false}}}}) : JSON.stringify({workflow_runs:[]});
};
syncBuiltinESMExports();`
    );
    const out = join(dir, 'snapshot.json');
    const output = execFileSync(
      process.execPath,
      [
        '--import',
        preload,
        resolve(import.meta.dirname, '../../merge-queue-speed.mjs'),
        '--out',
        out,
        '--hours',
        '3',
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_RUN_ID: 'fixture-run',
          GITHUB_RUN_ATTEMPT: '2',
        },
      }
    );
    const written = readFileSync(out, 'utf8');
    const summary = JSON.parse(written);
    expect(written).toBe(formatBiomeJson(summary));
    expect(written).toContain('["Fork PR Gate"]');
    expect(summary.collection).toMatchObject({
      status: 'collected',
      collectionId: 'fixture-run/2',
      mergedPrsComplete: true,
      groupRunsComplete: true,
    });
    expect(output).toContain('Merge-queue speed (3h)');
    expect(
      digestBlock(summary, { now: Date.now(), collectionId: 'fixture-run/2' })
    ).not.toBeNull();
    expect(
      digestBlock(summary, { now: Date.now(), collectionId: 'fixture-run/3' })
    ).toBeNull();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
