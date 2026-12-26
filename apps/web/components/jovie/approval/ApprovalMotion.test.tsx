import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ApprovalMotion } from './ApprovalMotion';

it('swaps immediately under reduced motion', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const view = render(
    <ApprovalMotion active composer='Ask'>
      Review
    </ApprovalMotion>
  );
  view.rerender(
    <ApprovalMotion active={false} composer='Ask'>
      Review
    </ApprovalMotion>
  );
  expect(screen.queryByText('Review')).toBeNull();
  expect(screen.getByText('Ask')).toBeVisible();
  expect(view.container.querySelector('svg')).toBeNull();
  vi.unstubAllGlobals();
  await expectNoA11yViolations(view.container);
});
