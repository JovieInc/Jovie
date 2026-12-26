import { describe, expect, it, vi } from 'vitest';
import { buildAudienceActions } from '@/components/features/dashboard/organisms/dashboard-audience-table/audience-actions';
import type { AudienceMember } from '@/types';

const baseMember: AudienceMember = {
  id: '1',
  type: 'email',
  displayName: 'Tim',
  locationLabel: '',
  geoCity: null,
  geoCountry: null,
  visits: 1,
  engagementScore: 50,
  intentLevel: 'high',
  latestActions: [],
  referrerHistory: [],
  utmParams: {},
  email: 'tim@example.com',
  emailVisibleToArtist: true,
  phone: null,
  spotifyConnected: false,
  purchaseCount: 0,
  tipAmountTotalCents: 0,
  tipCount: 0,
  tags: [],
  deviceType: null,
  lastSeenAt: null,
};

const callbacks = {
  onViewDetails: vi.fn(),
  onCopyEmail: vi.fn(),
  onCopyPhone: vi.fn(),
  onExportVCard: vi.fn(),
  onBlock: vi.fn(),
};

describe('buildAudienceActions', () => {
  it('disables email-only actions when the email is gated from the artist', () => {
    const items = buildAudienceActions(
      {
        ...baseMember,
        email: 'hidden@example.com',
        emailVisibleToArtist: false,
        phone: null,
      },
      callbacks
    );

    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'copy-email', disabled: true }),
      ])
    );
    expect(items).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'send-notification' }),
      ])
    );
  });

  it('offers the existing contact actions without promising notifications or blocking', () => {
    const sharedMember = { ...baseMember, phone: '+14155550123' };
    const items = buildAudienceActions(sharedMember, callbacks);
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'copy-email', label: 'Copy Email' }),
        expect.objectContaining({
          id: 'copy-phone',
          label: 'Copy Phone',
          disabled: false,
        }),
        expect.objectContaining({
          id: 'remove-member',
          label: 'Remove From Audience…',
          destructive: true,
        }),
      ])
    );
    expect(items).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'send-notification' }),
      ])
    );
    const remove = items.find(
      item => 'id' in item && item.id === 'remove-member'
    );
    if (!remove || !('onClick' in remove))
      throw new Error('Missing remove action');
    remove.onClick?.();
    expect(callbacks.onBlock).toHaveBeenCalledWith(sharedMember);
  });

  it('omits removal when the current surface cannot remove a member', () => {
    const items = buildAudienceActions(baseMember, {
      ...callbacks,
      canBlock: false,
    });
    expect(items).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'remove-member' })])
    );
    expect(items.at(-1)).toMatchObject({ id: 'export-contact' });
  });

  it('keeps email and phone copying gated when a member has not shared with the artist', () => {
    const items = buildAudienceActions(
      {
        ...baseMember,
        email: 'hidden@example.com',
        emailVisibleToArtist: false,
        phone: '+14155550123',
      },
      callbacks
    );

    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'copy-email', disabled: true }),
        expect.objectContaining({ id: 'copy-phone', disabled: true }),
      ])
    );
    expect(items).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'send-notification' }),
      ])
    );
  });
});
