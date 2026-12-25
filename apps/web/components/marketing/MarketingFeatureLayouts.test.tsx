import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HOMEPAGE_EDITORIAL_COPY as copy } from '@/data/homepageEditorialCopy';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  MarketingFeatureBeside,
  MarketingFeatureWide,
} from './MarketingFeatureLayouts';

const owner = 'apps/web/components/marketing/MarketingFeatureLayouts.test.tsx';
it.each([false, true])('names the split region with flip=%s', async flip => {
  const { container } = render(
    <MarketingFeatureBeside
      section='feature-split'
      headingId='profile'
      owner={owner}
      title={copy.profile.headline}
      support={copy.profile.body}
      flip={flip}
    >
      {null}
    </MarketingFeatureBeside>
  );
  expect(
    screen.getByRole('region', { name: copy.profile.headline })
  ).toHaveAttribute(
    'data-marketing-variant',
    flip ? 'phone-left' : 'phone-right'
  );
  await expectNoA11yViolations(container);
});
it('names the single product gallery in RTL', async () => {
  const { container } = render(
    <div dir='rtl'>
      <MarketingFeatureWide
        section='product-gallery'
        headingId='audience'
        owner={owner}
        title={copy.audience.headline}
        support={copy.audience.body}
      >
        {null}
      </MarketingFeatureWide>
    </div>
  );
  expect(
    screen.getByRole('region', { name: copy.audience.headline })
  ).toHaveAttribute('data-marketing-variant', 'single-stage');
  await expectNoA11yViolations(container);
});
