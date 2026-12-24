import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { MoreProofRequest } from './MoreProofRequest';

const press = async (...statuses: number[]) => {
  const fetcher = vi.fn();
  for (const status of statuses) {
    fetcher.mockResolvedValueOnce(new Response('{}', { status }));
  }
  vi.stubGlobal('fetch', fetcher);
  const onAsked = vi.fn();
  render(
    <MoreProofRequest profileId='p1' disabled={false} onAsked={onAsked} />
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Ask For More Proof' })
  );
  return { fetcher, onAsked };
};
afterEach(() => vi.unstubAllGlobals());

it.each([200, 409])('refreshes the inbox after %i', async status => {
  const { fetcher, onAsked } = await press(status);
  await waitFor(() => expect(onAsked).toHaveBeenCalledOnce());
  expect(fetcher).toHaveBeenCalledWith(
    '/api/admin/claim-verifications/p1/more-proof',
    { method: 'POST' }
  );
});

it('says so when it was not recorded, and can try again', async () => {
  const { onAsked } = await press(500, 200);
  expect(await screen.findByRole('alert')).toHaveTextContent('Not recorded');
  await userEvent.click(
    screen.getByRole('button', { name: 'Ask For More Proof' })
  );
  await waitFor(() => expect(onAsked).toHaveBeenCalledOnce());
  expect(screen.queryByRole('alert')).toBeNull();
});
