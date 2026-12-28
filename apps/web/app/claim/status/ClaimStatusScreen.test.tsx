import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  artistProofStage,
  withMoreProofRequested,
  withNewProofCode,
  withProofSent,
} from '@/lib/claim/artist-proof';
import {
  buildClaimVerificationRequest,
  type ClaimVerificationRecord,
} from '@/lib/claim/claim-verification';
import type { ClaimRefundStatus } from '@/lib/stripe/claim-rejection-refund';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ClaimStatusScreen } from './ClaimStatusScreen';
import { claimView } from './claim-status';

const NOW = new Date('2026-12-24T08:00:00.000Z');
const LATER = new Date('2026-12-26T08:00:00.000Z');
const asked = buildClaimVerificationRequest({
  spotifyArtistId: '06HL4z0CvFAxyc27GXpf02',
  artistName: 'Mid Artist',
  reach: 3_200,
  paid: false,
  proofOnly: true,
  now: NOW,
});
const withCode = withNewProofCode(asked, 'code-1', NOW)!;
const sent = withProofSent(withCode, {
  code: 'code-1',
  place: 'x_bio',
  now: NOW,
})!;

const show = (
  record: ClaimVerificationRecord | null,
  {
    now = NOW,
    waitingForSpotify = false,
    error = null as 'old_code' | null,
    sendProofAction = vi.fn(),
    refundStatus = undefined as ClaimRefundStatus | undefined,
    backToSteps = false,
  } = {}
) =>
  render(
    <ClaimStatusScreen
      proof={
        record &&
        claimView(
          {
            profileId: 'p1',
            handle: 'mid',
            record,
            stage: artistProofStage(record)!,
            refundStatus,
          },
          now
        )
      }
      now={now}
      waitingForSpotify={waitingForSpotify}
      backToSteps={backToSteps}
      error={error}
      getCodeAction={vi.fn()}
      sendProofAction={sendProofAction}
    />
  );
const page = () => screen.getByTestId('claim-status').textContent;

describe('ClaimStatusScreen', () => {
  it('shows the text to paste and every place it can go', () => {
    show(withCode);
    expect(screen.getByTestId('proof-text')).toHaveTextContent(
      'jov.ie/mid: code-1'
    );
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(page()).toContain('January 7');
    expect(
      screen.getByRole('button', { name: 'It’s In My Spotify Bio' })
    ).toBeEnabled();
  });

  it('sends the code shown with the place the artist picked', async () => {
    const sendProofAction = vi.fn();
    const { container } = show(withCode, { sendProofAction });
    await expectNoA11yViolations(container);
    await userEvent.click(screen.getByRole('radio', { name: 'X' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'It’s In My X Bio' })
    );
    await waitFor(() => expect(sendProofAction).toHaveBeenCalledOnce());
    const [code, form] = sendProofAction.mock.calls[0];
    expect(code).toBe('code-1');
    expect(form.get('place')).toBe('x_bio');
  });

  it.each([
    ['no claim', null],
    ['no code yet', asked],
    ['proof sent', sent],
    ['turned down', { ...sent, status: 'rejected' as const }],
    ['approved', { ...sent, status: 'verified' as const }],
  ])('has no axe violations with %s', async (_name, record) => {
    const { container } = show(record, { error: 'old_code' });
    await expectNoA11yViolations(container);
  });

  it('gives an artist who can’t edit any of these bios a way to reach us', () => {
    const { unmount } = show(withCode);
    expect(screen.getByRole('link', { name: 'Email Support' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^mailto:/)
    );
    unmount();
    show(sent);
    expect(screen.queryByRole('link', { name: 'Email Support' })).toBeNull();
  });

  it('offers a new code once the old one runs out', () => {
    show(withCode, { now: new Date('2027-01-08T08:00:00.000Z') });
    expect(screen.queryByTestId('proof-text')).toBeNull();
    expect(screen.getByRole('button', { name: 'Get Code' })).toBeEnabled();
  });

  it('says where we are looking, and owns up when we are late', () => {
    const { unmount } = show(sent);
    expect(page()).toContain('X bio by');
    expect(page()).toContain(
      "A person checks within 24 hours. Keep the line up until Jovie shows you're confirmed."
    );
    expect(page()).toContain('X bio');
    unmount();
    show(sent, { now: LATER });
    expect(page()).toContain('longer than we said');
  });

  it('keeps the line copyable and the steps reachable after the artist tells us', () => {
    const { unmount } = show(sent);
    expect(screen.getByTestId('proof-text')).toHaveTextContent(
      'jov.ie/mid: code-1'
    );
    expect(screen.getByRole('button', { name: 'Copy' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Open Jovie' })).toHaveAttribute(
      'href',
      '/app'
    );
    expect(
      screen.getByRole('link', { name: 'Back To The Steps' })
    ).toHaveAttribute('href', '/claim?state=status&step=code');
    unmount();

    show(sent, { backToSteps: true });
    expect(screen.getByTestId('proof-text')).toHaveTextContent('code-1');
    expect(screen.getByRole('radio', { name: 'X' })).toBeChecked();
    expect(
      screen.getByRole('link', { name: 'Keep My Answer' })
    ).toHaveAttribute('href', '/claim?state=status');
    expect(screen.getByRole('link', { name: 'Open Jovie' })).toBeVisible();
  });

  it('still shows the line we look for once the code is too old to send again', () => {
    show(sent, {
      backToSteps: true,
      now: new Date('2027-01-08T08:00:00.000Z'),
    });
    expect(screen.getByTestId('proof-text')).toHaveTextContent('code-1');
    expect(
      screen.queryByRole('link', { name: 'Back To The Steps' })
    ).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('never reopens the steps for a decided claim', () => {
    for (const status of ['rejected', 'verified'] as const) {
      const { unmount } = show({ ...sent, status }, { backToSteps: true });
      expect(screen.queryByTestId('proof-text')).toBeNull();
      unmount();
    }
  });

  it.each([
    ['no claim', null],
    ['no code yet', asked],
    ['a code', withCode],
    ['proof sent', sent],
    ['more proof needed', withMoreProofRequested(sent, 'code-2', NOW)],
    ['turned down', { ...sent, status: 'rejected' as const }],
    ['approved', { ...sent, status: 'verified' as const }],
  ])('always has a way out with %s', (_name, record) => {
    show(record);
    expect(screen.getByRole('link', { name: 'Open Jovie' })).toHaveAttribute(
      'href',
      '/app'
    );
  });

  it('says when we need more proof', () => {
    show(withMoreProofRequested(sent, 'code-2', NOW));
    expect(
      screen.getByRole('heading', { name: 'We couldn’t find it.' })
    ).toBeVisible();
    expect(screen.getByTestId('proof-text')).toHaveTextContent('code-2');
    expect(page()).toContain('Replace the old code with this one');
  });

  it.each(['succeeded', 'pending', 'failed', null, undefined] as const)(
    'shows the Stripe refund result for %s',
    refundStatus => {
      show(
        { ...sent, paidAt: NOW.toISOString(), status: 'rejected' },
        { refundStatus }
      );
      expect(page()?.includes('refunded your first month')).toBe(
        refundStatus === 'succeeded'
      );
      expect(page()?.includes('Your refund is on its way.')).toBe(
        refundStatus === 'pending'
      );
      expect(screen.getByRole('link', { name: 'Email Support' })).toBeVisible();
    }
  );

  it('never mentions a refund for an unpaid claim', () => {
    show({ ...sent, status: 'rejected' }, { refundStatus: 'succeeded' });
    expect(page()).not.toMatch(/refund/i);
  });
  it('mentions the bio text only to artists who sent it', () => {
    const { unmount } = show({ ...sent, status: 'verified' });
    expect(page()).toContain('take the line out');
    unmount();
    show({ ...asked, status: 'verified' });
    expect(page()).not.toContain('take the line out');
  });

  it('waits for Spotify without requesting proof or releasing the page', () => {
    show(null, { waitingForSpotify: true });
    expect(page()).toContain('Your page stays private');
    expect(screen.getByRole('link', { name: 'Check Again' })).toHaveAttribute(
      'href',
      '/claim?state=status'
    );
    expect(screen.queryByTestId('proof-text')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Jovie' })).toHaveAttribute(
      'href',
      '/app'
    );
  });

  it('has nothing to ask without a claim, and shows errors', () => {
    show(null, { error: 'old_code' });
    expect(page()).toContain('Nothing to confirm');
    expect(screen.getByRole('alert')).toHaveTextContent('no longer works');
  });
});
