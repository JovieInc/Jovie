import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { VisitorNotice } from './VisitorNotice';

it('offers only the next step to a waiting artist', async () => {
  const { container } = render(
    <VisitorNotice
      blocker={{
        message: 'Profile private. Check your claim.',
        href: CLAIM_STATUS_HREF,
      }}
    />
  );
  expect(
    screen.getByRole('link', { name: /Check your claim/ })
  ).toHaveAttribute('href', CLAIM_STATUS_HREF);
  await expectNoA11yViolations(container);
});
