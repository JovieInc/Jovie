import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-review.mjs';

describe('certification declarations', () => {
  it('route no capture for co-located cert and screen JSON alone', () => {
    expect(
      routeChangedFiles([
        'apps/web/app/(auth)/signin/SignInPageClient.cert.json',
        'apps/web/components/atoms/ImageWithFallback.cert.json',
        'apps/web/app/app/(shell)/settings/page.screen.json',
      ])
    ).toMatchObject({ shouldReview: false, reason: 'no-ui-change' });
  });

  it('still routes the component beside them', () => {
    const result = routeChangedFiles([
      'apps/web/components/atoms/ImageWithFallback.cert.json',
      'apps/web/components/atoms/ImageWithFallback.tsx',
    ]);
    expect(result.shouldReview).toBe(true);
  });
});
