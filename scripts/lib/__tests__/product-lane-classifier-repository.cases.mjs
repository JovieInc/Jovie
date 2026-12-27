import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from '../child-process.mjs';
import {
  classifyProductLanes,
  ProductLaneClassificationError,
} from '../product-lane-classifier.mjs';

import { assertProductLaneProvenance } from '../product-lane-finalize.mjs';

export function defineProductLaneContractTests() {
  defineProductLaneProvenanceTests();
  it('rejects unknown paths and maps every tracked path', () => {
    expect(() => classifyProductLanes(['new-product/main.ts'])).toThrow(
      ProductLaneClassificationError
    );
    const tracked = execFileSync('git', ['ls-files', '-z'], {
      encoding: 'utf8',
    })
      .split('\0')
      .filter(Boolean);
    expect(() => classifyProductLanes(tracked)).not.toThrow();
  });
}

const execution = {
  sha: 'a'.repeat(40),
  runId: '48395265899',
  runAttempt: '2',
};

function defineProductLaneProvenanceTests() {
  describe('product lane receipt provenance', () => {
    it.each([
      ['sha', 'main'],
      ['runId', '0'],
      ['runId', '1e3'],
      ['runId', 48395265899],
      ['runAttempt', undefined],
      ['runAttempt', '02'],
      ['runAttempt', '2.5'],
    ])('rejects malformed %s (%s) on either side', (field, value) => {
      const invalid = { ...execution, [field]: value };
      expect(() => assertProductLaneProvenance(invalid, execution)).toThrow(
        `Invalid product-lane intake provenance: ${field}`
      );
      expect(() => assertProductLaneProvenance(execution, invalid)).toThrow(
        `Invalid product-lane results provenance: ${field}`
      );
    });

    it.each([
      ['pull_request', {}, 'success', null],
      ['merge_group', {}, 'success', null],
      ['push', {}, 'failure', null],
      ['pull_request', { sha: 'b'.repeat(40) }, 'success', 'sha'],
      ['merge_group', { runId: '48395265898' }, 'success', 'runId'],
      ['push', { runAttempt: '1' }, 'success', 'runAttempt'],
      ['push', { runAttempt: undefined }, 'success', 'invalid'],
      ['merge_group', { runAttempt: '1' }, 'success', null, '1'],
      ['merge_group', { runAttempt: '1' }, 'success', 'runAttempt', '2'],
      ['merge_group', { runAttempt: '3' }, 'success', 'newer', '3'],
    ])(
      'joins %s artifacts with provenance override %j',
      (event, override, web, rejection, intakeAttempt = '') => {
        const root = mkdtempSync(
          join(tmpdir(), 'jovie-product-lane-provenance-')
        );
        try {
          const artifacts = join(root, 'product-lane-receipt');
          mkdirSync(artifacts);
          const blog = event === 'merge_group';
          const receipt = classifyProductLanes(
            [
              blog
                ? 'apps/web/content/blog/a-safe-article.md'
                : 'apps/web/app/page.tsx',
            ],
            { qualificationProfile: blog ? 'content-only' : 'full' }
          );
          writeFileSync(
            join(artifacts, 'receipt.json'),
            JSON.stringify({
              ...receipt,
              provenance: { ...execution, ...override },
            })
          );
          const summary = join(root, 'summary.md');
          const joined = spawnSync(
            'bash',
            ['.github/scripts/ci/join-product-lane-results.sh'],
            {
              encoding: 'utf8',
              env: {
                PATH: process.env.PATH,
                RUNNER_TEMP: root,
                GITHUB_EVENT_NAME: event,
                GITHUB_SHA: execution.sha,
                GITHUB_RUN_ID: execution.runId,
                GITHUB_RUN_ATTEMPT: execution.runAttempt,
                GITHUB_SERVER_URL: 'https://github.com',
                GITHUB_REPOSITORY: 'JovieInc/Jovie',
                GITHUB_STEP_SUMMARY: summary,
                RUN_WEB: 'true',
                RUN_IOS: 'false',
                RUN_MAC: 'false',
                RUN_CROSS: 'false',
                RUN_OPERATIONS: 'false',
                BLOG_CONTENT_ONLY: String(blog),
                BLOG: blog ? web : 'skipped',
                WEB_UNIT: blog ? 'skipped' : web,
                WEB_BUILD: blog ? 'skipped' : 'success',
                WEB_OVIE: blog ? 'skipped' : 'success',
                WEB_OVIE_TYPECHECK: blog ? 'skipped' : 'success',
                IOS: 'skipped',
                MAC: 'skipped',
                CROSS: 'skipped',
                FAST: 'success',
                RISK_RULES: '',
                INTAKE_RUN_ATTEMPT: intakeAttempt,
              },
            }
          );
          const finalPath = join(artifacts, 'final.json');
          if (rejection) {
            expect(joined.status, joined.stderr).toBe(1);
            expect(joined.stderr).toContain(
              {
                invalid: 'Invalid product-lane intake provenance: runAttempt',
                newer: 'Product-lane intake is newer than this run attempt',
              }[rejection] ?? `Product-lane provenance mismatch: ${rejection}`
            );
            expect(existsSync(finalPath)).toBe(false);
            expect(existsSync(summary)).toBe(false);
          } else {
            const passed = web === 'success';
            expect(joined.status, joined.stderr).toBe(passed ? 0 : 1);
            expect(JSON.parse(readFileSync(finalPath, 'utf8'))).toMatchObject({
              aggregatePassed: passed,
              independentlyShippableProducts: passed ? ['web'] : [],
              provenance: execution,
              actualResults: {
                provenance: execution,
                lanes: { web: [web, ...Array(blog ? 1 : 4).fill('success')] },
              },
            });
            expect(readFileSync(join(artifacts, 'final.md'), 'utf8')).toContain(
              `Aggregate admission: ${passed ? 'passed' : 'failed'}`
            );
          }
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      }
    );
  });
}
