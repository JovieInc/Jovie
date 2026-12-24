import { render, screen } from '@testing-library/react';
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
import { ClaimStatusScreen } from './ClaimStatusScreen';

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
  { now = NOW, error = null as 'old_code' | null } = {}
) =>
  render(
    <ClaimStatusScreen
      proof={
        record && {
          profileId: 'p1',
          handle: 'mid',
          record,
          stage: artistProofStage(record)!,
        }
      }
      now={now}
      error={error}
      getCodeAction={vi.fn()}
      sendProofAction={vi.fn()}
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
    expect(page()).toContain('within 24 hours');
    expect(page()).toContain('January 7');
    expect(
      screen.getByRole('button', { name: 'I Added The Text' })
    ).toBeEnabled();
  });

  it('offers a new code once the old one runs out', () => {
    show(withCode, { now: new Date('2027-01-08T08:00:00.000Z') });
    expect(screen.queryByTestId('proof-text')).toBeNull();
    expect(screen.getByRole('button', { name: 'Get Code' })).toBeEnabled();
  });

  it('says where we are looking, and owns up when we are late', () => {
    const { unmount } = show(sent);
    expect(page()).toContain('within 24 hours of when you sent it');
    expect(page()).toContain('X bio');
    unmount();
    show(sent, { now: LATER });
    expect(page()).toContain('longer than the 24 hours we promised');
  });

  it('says when we need more proof', () => {
    show(withMoreProofRequested(sent, 'code-2', NOW));
    expect(
      screen.getByRole('heading', { name: 'We need more proof' })
    ).toBeVisible();
    expect(screen.getByTestId('proof-text')).toHaveTextContent('code-2');
    expect(page()).toContain('Replace the old code with this one');
  });

  it('mentions a refund only when there was one', () => {
    const { unmount } = show({ ...sent, status: 'rejected' });
    expect(page()).not.toContain('refunded');
    unmount();
    show({ ...sent, status: 'rejected', refundId: 're_1' });
    expect(page()).toContain('refunded your first month');
  });

  it('mentions the bio text only to artists who sent it', () => {
    const { unmount } = show({ ...sent, status: 'verified' });
    expect(page()).toContain('take the text out');
    unmount();
    show({ ...asked, status: 'verified' });
    expect(page()).not.toContain('take the text out');
  });

  it('has nothing to ask without a claim, and shows errors', () => {
    show(null, { error: 'old_code' });
    expect(page()).toContain('Nothing to confirm');
    expect(screen.getByRole('alert')).toHaveTextContent('no longer works');
  });
});
