import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after } from 'node:test';

const roots = [];
export function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'quality-gap-finder-'));
  roots.push(root);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

export const COMPONENT = 'export function Card() { return null; }\n';
export const DEPLOYED_SHA = 'a'.repeat(40);

export function escapedDefectEvidence(overrides = {}) {
  const evidence = {
    schema: 'jovie.escaped-defect-closure/v1',
    originatingIssue: 'JOV-9',
    reproduction: {
      evidenceRef: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    },
    productRepair: {
      fixRef: 'https://github.com/JovieInc/Jovie/pull/9',
      deployedBuild: {
        sha: DEPLOYED_SHA,
        url: 'https://jovie-example-jovie.vercel.app',
        deploymentId: 'dpl_exact_build_123',
        evidenceRef:
          'https://github.com/JovieInc/Jovie/actions/runs/1#production-verified',
        verifiedAt: '2026-09-28T10:00:00Z',
      },
      journeyRetestRef:
        'https://github.com/JovieInc/Jovie/actions/runs/2#original-report',
    },
    detection: {
      originatingIssue: 'JOV-9',
      gapClass: 'missing-invariant',
      gapAnalysis:
        'Certification covered render success but not the failed interaction outcome.',
      learningCompiler: {
        issue: 'JOV-7084',
        outputRef:
          'https://linear.app/jovie/issue/JOV-7084#compiled-detector-output',
      },
      detectorRef: 'scripts/quality-gap-finder.test.mjs',
      coveredClass: 'escaped defects closed without paired detector evidence',
      deliberateRedRef:
        'https://github.com/JovieInc/Jovie/actions/runs/3#deliberate-red',
      verification: {
        status: 'live-verified',
        evidenceRef:
          'https://github.com/JovieInc/Jovie/actions/runs/3#detector-live',
        verifiedAt: '2026-09-28T11:00:00Z',
      },
    },
    remediation: { mode: 'not-automatic' },
    ...overrides,
  };
  return `<!-- escaped-defect-closure:v1\n${JSON.stringify(evidence)}\n-->`;
}
