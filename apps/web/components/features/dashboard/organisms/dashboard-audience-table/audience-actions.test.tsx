import { describe, expect, it, vi } from 'vitest';
import type { AudienceMember } from '@/types';
import { buildAudienceActions } from './audience-actions';

const member: AudienceMember = {
  id: 'audience-actions-member',
  type: 'email',
  displayName: 'Sasha Fan',
  locationLabel: '',
  geoCity: null,
  geoCountry: null,
  visits: 1,
  engagementScore: 50,
  intentLevel: 'high',
  latestActions: [],
  referrerHistory: [],
  utmParams: {},
  email: 'sasha@example.com',
  emailVisibleToArtist: true,
  phone: '+14155550123',
  spotifyConnected: false,
  purchaseCount: 0,
  tipAmountTotalCents: 0,
  tipCount: 0,
  tags: [],
  deviceType: null,
  lastSeenAt: null,
};

function createCallbacks() {
  return {
    onViewDetails: vi.fn(),
    onCopyEmail: vi.fn(),
    onCopyPhone: vi.fn(),
    onExportVCard: vi.fn(),
    onBlock: vi.fn(),
  };
}

describe('audience action callback forwarding', () => {
  it.each([
    ['view-details', 'View Details', 'onViewDetails'],
    ['copy-email', 'Copy Email', 'onCopyEmail'],
    ['copy-phone', 'Copy Phone', 'onCopyPhone'],
    ['export-contact', 'Export As vCard', 'onExportVCard'],
    ['remove-member', 'Remove From Audience…', 'onBlock'],
  ] as const)(
    '%s invokes only its matching callback with the selected member',
    (id, label, callbackName) => {
      const callbacks = createCallbacks();
      const items = buildAudienceActions(member, callbacks);
      const action = items.find(item => 'id' in item && item.id === id);
      if (!action || !('onClick' in action)) {
        throw new Error(`Missing action: ${id}`);
      }

      expect(action.label).toBe(label);
      expect(action.disabled).not.toBe(true);
      action.onClick();

      expect(callbacks[callbackName]).toHaveBeenCalledExactlyOnceWith(member);
      for (const [name, callback] of Object.entries(callbacks)) {
        if (name !== callbackName) expect(callback).not.toHaveBeenCalled();
      }
    }
  );

  it('keeps group separators separate from executable actions', () => {
    const items = buildAudienceActions(member, createCallbacks());
    const separators = items.filter(item => 'type' in item);

    expect(separators.length).toBeGreaterThan(0);
    for (const separator of separators) {
      expect(separator).toEqual({ type: 'separator' });
      expect(separator).not.toHaveProperty('onClick');
    }
  });
});
