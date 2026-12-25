import { describe, expect, it, vi } from 'vitest';
import type { AudienceMember } from '@/types';
import { buildAudienceActions } from './audience-actions';
import {
  getAudienceIdentityChip,
  isAudienceMemberReachable,
} from './row-contract';
import { downloadVCard } from './utils';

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
  phoneVisibleToArtist: true,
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
    ['remove-member', 'Remove Member', 'onBlock'],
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

it.each([
  [true, false],
  [false, true],
  [false, false],
  [true, true],
])(
  'uses independent grants in the list and downloaded vCard (%s, %s)',
  async (email, phone) => {
    const row = {
      ...member,
      emailVisibleToArtist: email,
      phoneVisibleToArtist: phone,
    };
    const chip = getAudienceIdentityChip(row, 'Avery');
    expect(chip).toBe(email ? member.email : phone ? '+1 ••• 0123' : null);
    expect(isAudienceMemberReachable(row)).toBe(email || phone);
    const createObjectURL = vi
      .fn<(blob: Blob) => string>()
      .mockReturnValue('blob:contact');
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL,
        revokeObjectURL: vi.fn(),
      })
    );
    try {
      const items = buildAudienceActions(row, {
        ...createCallbacks(),
        onExportVCard: downloadVCard,
      });
      const action = items.find(
        item => 'id' in item && item.id === 'export-contact'
      );
      if (!action || !('onClick' in action))
        throw new Error('Missing vCard action');
      action.onClick();
      const reader = new FileReader();
      const text = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsText(createObjectURL.mock.calls[0][0]);
      });
      expect(text.includes('EMAIL:sasha@example.com')).toBe(email);
      expect(text.includes('TEL:+14155550123')).toBe(phone);
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  }
);
