import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { PROOF_WARNING } from '@/lib/claim/artist-proof';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProofForm } from './ProofForm';

it('sends the shown code with the place the artist picked', async () => {
  const sendProofAction = vi.fn(
    async (_code: string, _formData: FormData) => undefined
  );
  const { container } = render(
    <ProofForm
      handle='mid'
      code='code-1'
      expiresAt={new Date('2027-01-07T08:00:00.000Z')}
      sendProofAction={sendProofAction}
    />
  );
  await expectNoA11yViolations(container);
  expect(screen.getByTestId('proof-text')).toHaveTextContent('code-1');
  expect(container).toHaveTextContent('This code works until January 7.');

  expect(screen.queryByText(/has to link to/)).toBeNull();
  await userEvent.click(screen.getByRole('radio', { name: /Instagram/ }));
  expect(
    screen.getByText(
      'Your Spotify artist page has to link to your Instagram. Add the link in Spotify for Artists.'
    )
  ).toBeVisible();
  await userEvent.click(
    screen.getByRole('button', { name: 'It’s In My Instagram Bio' })
  );
  await waitFor(() => expect(sendProofAction).toHaveBeenCalledTimes(1));
  const [code, formData] = sendProofAction.mock.calls[0]!;
  expect(code).toBe('code-1');
  expect(formData.get('place')).toBe('instagram_bio');
});

it('shortens the line for TikTok and keeps the warning on the screen', async () => {
  render(
    <ProofForm
      handle='neonharbor'
      code='jovie-verify-7KQ2M9XABC'
      expiresAt={new Date('2027-01-07T08:00:00.000Z')}
      sendProofAction={vi.fn(async () => undefined)}
    />
  );
  const line = () => screen.getByTestId('proof-text').textContent ?? '';
  expect(line()).toContain(PROOF_WARNING);

  await userEvent.click(screen.getByRole('radio', { name: /TikTok/ }));
  expect(line()).toBe(
    'Jovie claim for jov.ie/neonharbor: jovie-verify-7KQ2M9XABC'
  );
  expect(line().length).toBeLessThanOrEqual(80);
  expect(screen.getByText(PROOF_WARNING)).toBeVisible();
});

it('asks for a fresh copy when the line changes', async () => {
  const user = userEvent.setup();
  render(
    <ProofForm
      handle='neonharbor'
      code='jovie-verify-7KQ2M9XABC'
      expiresAt={new Date('2027-01-07T08:00:00.000Z')}
      sendProofAction={vi.fn(async () => undefined)}
    />
  );
  await user.click(screen.getByRole('button', { name: 'Copy' }));
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
  await user.click(screen.getByRole('radio', { name: /TikTok/ }));
  expect(screen.getByRole('button', { name: 'Copy' })).toBeVisible();
});

it('keeps the hidden radio dots out of the row of bios', () => {
  render(
    <ProofForm
      handle='mid'
      code='code-1'
      expiresAt={new Date('2027-01-07T08:00:00.000Z')}
      sendProofAction={vi.fn(async () => undefined)}
    />
  );
  // `sr-only` alone lost to the radio's own `relative`, so each dot still took
  // room: the first bio sat out of line and the last one wrapped alone.
  for (const radio of screen.getAllByRole('radio')) {
    expect(radio).toHaveClass('sr-only', 'absolute');
    expect(radio).not.toHaveClass('relative');
  }
});
