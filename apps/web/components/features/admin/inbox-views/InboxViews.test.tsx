import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { InboxViews } from './InboxViews';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

it.each([
  ['decisions', 'Decisions', 'Design', '/app/ov/inbox?view=design'],
  ['design', 'Design', 'Decisions', '/app/ov/inbox'],
] as const)(
  'opens the other view from %s',
  async (value, here, other, href) => {
    const { container } = render(<InboxViews value={value} />);
    expect(screen.getByRole('tab', { name: here })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await userEvent.setup().click(screen.getByRole('tab', { name: other }));
    expect(push).toHaveBeenLastCalledWith(href);
    await expectNoA11yViolations(container);
  }
);
