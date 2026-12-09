import { describe, expect, it } from 'vitest';
import {
  leadSourceRow,
  waitlistSourceRow,
} from './canonical-contact-source-rows';

describe('canonical contact source rows', () => {
  it('materializes display names for handle-only leads and waitlist social URLs', () => {
    const lead = leadSourceRow(
      {
        id: 'lead_1',
        displayName: null,
        contactEmail: null,
        handle: 'midnightcollective',
        status: 'suggested',
        outreachStatus: null,
        avatarUrl: null,
        creatorProfileId: null,
        signupUserId: null,
        approvedAt: null,
        ingestedAt: new Date('2026-04-02'),
        firstContactedAt: null,
        signupAt: null,
        paidAt: null,
        createdAt: new Date('2026-04-02'),
        updatedAt: new Date('2026-04-02'),
      },
      new Map()
    );
    expect(lead?.displayName).toBe('@midnightcollective');

    const waitlist = waitlistSourceRow({
      id: 'waitlist_1',
      fullName: null,
      emailNormalized: null,
      status: 'waitlisted',
      socialUrl: 'https://instagram.com/northernlights',
      approvedAt: null,
      invitedAt: null,
      signedUpAt: null,
      waitlistedAt: new Date('2026-04-03'),
      createdAt: new Date('2026-04-03'),
      updatedAt: new Date('2026-04-03'),
    });
    expect(waitlist?.displayName).toBe('@northernlights');
  });
});
