import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { InlineNotificationsFlowSkeleton } from './InlineNotificationsFlowSkeleton';

it('announces loading without exposing unfinished fields', async () => {
  const { container } = render(<InlineNotificationsFlowSkeleton />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Loading subscription form'
  );
  expect(screen.queryByRole('textbox')).toBeNull();
  await expectNoA11yViolations(container);
});
