import { expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { execFileSync } from '../child-process.mjs';
import {
  classifyProductLanes,
  ProductLaneClassificationError,
} from '../product-lane-classifier.mjs';

export function defineRepositoryClassificationTests() {
  it('routes network policy to operations without admitting neighboring configuration', () => {
    expect(
      classifyProductLanes(['config/test-network-allowlist.json']).selectedLanes
    ).toEqual(['operations']);
    expect(() =>
      classifyProductLanes(['config/unreviewed-policy.json'])
    ).toThrow(ProductLaneClassificationError);
  });
  it('treats only the exact adversarial runner config as non-rendering', () => {
    const file = 'apps/web/lib/eval/adversarial/vitest.config.real-eval.mts';
    expect(routeChangedFiles([file])).toEqual({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    });
    const neighbor = 'apps/web/lib/eval/adversarial/presentation.mts';
    expect(routeChangedFiles([file, neighbor]).missingCoverage).toEqual([
      { file: neighbor, reason: 'unsupported-surface' },
    ]);
  });
  it('preserves actual UI capture requirements beside runner configuration', () => {
    const result = routeChangedFiles([
      'apps/web/lib/eval/adversarial/vitest.config.real-eval.mts',
      'apps/web/components/features/dashboard/organisms/DashboardHeader.tsx',
    ]);
    expect(result.shouldReview).toBe(true);
    expect(result.routes).toEqual(['/app/chat']);
    expect(result.missingCoverage).toBeUndefined();
  });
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
