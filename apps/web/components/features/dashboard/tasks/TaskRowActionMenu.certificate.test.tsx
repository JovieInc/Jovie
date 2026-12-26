import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TaskRowActionMenu } from './TaskRowActionMenu';

describe('TaskRowActionMenu certificate', () => {
  it('keeps the closed trigger axe-clean in both visibilities', async () => {
    const items = [{ id: 'mark-done', label: 'Mark Done', onClick: vi.fn() }];
    const always = render(<TaskRowActionMenu items={items} />);
    expect(
      screen.getByRole('button', { name: 'Open Task Actions' })
    ).toBeVisible();
    await expectNoA11yViolations(always.container);
    always.unmount();

    const hover = render(
      <TaskRowActionMenu items={items} visibility='hover' selected />
    );
    await expectNoA11yViolations(hover.container);
  });

  it('runs the chosen action once from the open menu', async () => {
    const user = userEvent.setup();
    const onFinish = vi.fn();
    render(
      <TaskRowActionMenu
        items={[{ id: 'mark-done', label: 'Mark Done', onClick: onFinish }]}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Open Task Actions' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Mark Done' })
    );
    expect(onFinish).toHaveBeenCalledOnce();
  });
});
