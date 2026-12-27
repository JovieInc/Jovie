import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { CardFailureProvider } from './CardFailureProvider';

const { mutate, status } = vi.hoisted(() => ({
  mutate: vi.fn(),
  status: { cardFailed: true, isPro: false },
}));
vi.mock('@/lib/queries', () => ({
  useBillingStatusQuery: () => ({ data: status }),
  usePortalMutation: () => ({ mutate }),
}));

it('offers the portal outside billing and clears on recovery without a reload', async () => {
  const view = (enabled: boolean) => (
    <CardFailureProvider enabled={enabled}>
      <p>Work</p>
    </CardFailureProvider>
  );
  const { rerender, container } = render(view(false));
  expect(screen.queryByRole('alert')).toBeNull();
  rerender(view(true));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Your card didn’t go through'
  );
  await userEvent.click(screen.getByRole('button', { name: 'Update Card' }));
  expect(mutate).toHaveBeenCalledWith(
    undefined,
    expect.objectContaining({ onSuccess: expect.any(Function) })
  );
  await expectNoA11yViolations(container);
  status.isPro = true;
  rerender(view(true));
  expect(screen.queryByRole('alert')).toBeNull();
});
