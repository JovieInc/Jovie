import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  CardFailureBar,
  CardFailureDock,
  CardFailureProvider,
  useAskBoxCardFailure,
} from './CardFailureProvider';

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
      <CardFailureDock />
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

function AskBox() {
  return useAskBoxCardFailure() ? <CardFailureBar /> : <input />;
}

it('shows one bar, in the Ask Jovie box when the page has one', async () => {
  status.isPro = false;
  const view = (askBox: boolean) => (
    <CardFailureProvider enabled>
      {askBox ? <AskBox /> : null}
      <CardFailureDock />
    </CardFailureProvider>
  );
  const { rerender } = render(view(true));
  await screen.findByRole('alert');
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.queryByRole('textbox')).toBeNull();
  rerender(view(false));
  expect(await screen.findAllByRole('alert')).toHaveLength(1);
});

it('docks in the page flow, never over the page', async () => {
  status.isPro = false;
  render(
    <CardFailureProvider enabled>
      <CardFailureDock />
    </CardFailureProvider>
  );
  const bar = await screen.findByRole('alert');
  for (let node = bar.parentElement; node; node = node.parentElement)
    expect(node.className).not.toMatch(/(^|[\s:])(fixed|absolute)(\s|$)/);
});
