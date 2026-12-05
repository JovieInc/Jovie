import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  cronGapMinutes,
  triggerNames,
  workflowTriggers,
} from '../../../../../scripts/lib/workflow-triggers.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..', '..', '..', '..', '..');
const workflowPath = resolve(
  repoRoot,
  '.github/workflows/m2-revenue-path-canary.yml'
);

describe('M2 revenue-path canary workflow (JOV-6439)', () => {
  const workflow = readFileSync(workflowPath, 'utf8');

  it('is a production-liveness clock with daily and deploy-hook triggers', () => {
    expect(workflow).toContain('# clock-class: production-liveness');
    expect(workflow).toContain(
      '# controller-hop-exception: jovie-controller-hop/v1'
    );
    expect(workflow).toContain('# accountable-writer: Gem');
    expect(workflow).toContain('# necessary-trust-boundary:');
    expect(workflow).toContain('# removal-trigger:');
    expect(workflow).toContain('`big-pr` opt-out as #17861');
    // Daily clock, deploy-hook workflow_call and manual dispatch only.
    const on = workflowTriggers(workflow);
    expect(triggerNames(on)).toEqual([
      'schedule',
      'workflow_call',
      'workflow_dispatch',
    ]);
    expect(cronGapMinutes(on).max).toBeLessThanOrEqual(1440);
  });

  it('is distinct from generic uptime and the existing canaries', () => {
    expect(workflow).toContain('Distinct from Canary Health Gate');
    expect(workflow).toContain(
      'signed-out to claim to 199 USD Pro checkout to activation'
    );
    expect(workflow).toContain('JOV-6439');
    expect(workflow).toContain(
      'pnpm --filter=@jovie/web exec tsx scripts/m2-revenue-path-canary.ts'
    );
    expect(workflow).not.toContain('canary-health-gate.yml');
    expect(workflow).not.toContain('synthetic-golden-path.spec.ts');
  });

  it('writes a receipt and files Linear plus Slack on red', () => {
    expect(workflow).toContain('--receipt');
    expect(workflow).toContain('m2-revenue-path-receipt.json');
    expect(workflow).toContain('result.brokenArtistLoops');
    expect(workflow).toContain('scripts/m2-revenue-path-canary-intake.mjs');
    expect(workflow).toContain('LINEAR_API_KEY');
    expect(workflow).toContain('Slack alert on red');
    expect(workflow).toContain('File Linear issue on red');
  });

  it.each([
    {
      scenario: 'a passing profile certificate',
      certificateStatus: 0,
      certificateOutput: '{"checks":[{"id":"about-present","status":"pass"}]}',
      failureDetail: null,
    },
    {
      scenario: 'a red profile certificate',
      certificateStatus: 7,
      certificateOutput: '{"checks":[{"id":"about-present","status":"fail"}]}',
      failureDetail: 'check about-present',
    },
    {
      scenario: 'a certificate command that produces no result',
      certificateStatus: 23,
      certificateOutput: '',
      failureDetail: 'certificate failed (see run log)',
    },
  ])(
    'writes a truthful M2 receipt for $scenario',
    ({ certificateStatus, certificateOutput, failureDetail }) => {
      const run = workflow
        .split('      - name: Canonical artist profile certificate\n')[1]
        ?.split('\n      - name: ')[0]
        ?.split('        run: |\n')[1]
        ?.replace(/^ {10}/gm, '');
      if (!run)
        throw new Error('Canonical profile certificate shell is missing');

      const directory = mkdtempSync(join(tmpdir(), 'm2-receipt-'));
      try {
        const receiptPath = join(directory, 'm2-revenue-path-receipt.json');
        const canaryStep = { name: 'signed_out', ok: true };
        writeFileSync(
          receiptPath,
          JSON.stringify({ pass: true, steps: [canaryStep] })
        );
        const result = spawnSync(
          'bash',
          [
            '-e',
            '-o',
            'pipefail',
            '-c',
            'pnpm() { printf "%s" "$CERTIFICATE_OUTPUT"; return "$CERTIFICATE_STATUS"; };\n' +
              run,
          ],
          {
            encoding: 'utf8',
            env: {
              ...process.env,
              M2_CANARY_RECEIPT_PATH: receiptPath,
              PROFILE_CERT_DIR: join(directory, 'profile'),
              CERTIFICATE_OUTPUT: certificateOutput,
              CERTIFICATE_STATUS: String(certificateStatus),
            },
          }
        );

        expect(result.error).toBeUndefined();
        expect(result.status).toBe(certificateStatus);
        expect(JSON.parse(readFileSync(receiptPath, 'utf8'))).toEqual({
          pass: failureDetail === null,
          steps:
            failureDetail === null
              ? [canaryStep]
              : [
                  canaryStep,
                  {
                    name: 'canonical-profile-certificate',
                    ok: false,
                    detail: failureDetail,
                  },
                ],
        });
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  );

  it('pins checkout on main without credentials', () => {
    expect(workflow).toContain(
      'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1'
    );
    expect(workflow).toContain('ref: main');
    expect(workflow).toContain('persist-credentials: false');
    expect(workflow).toContain('contents: read');
  });
});
