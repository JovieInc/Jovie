import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('blog article capture routing', () => {
  for (const file of [
    'apps/web/app/(marketing)/blog/[slug]/loading.tsx',
    'apps/web/app/(marketing)/blog/components/BlogArticleFrame.tsx',
    'apps/web/components/organisms/BlogPostPage.tsx',
  ]) {
    it(`captures the served blog article for ${file}`, () => {
      assert.deepEqual(routeChangedFiles([file], { fallback: false }), {
        shouldReview: true,
        routes: ['/blog/the-friday-problem'],
        reason: 'ui-change',
        review_status: 'advisory',
      });
    });
  }
});
