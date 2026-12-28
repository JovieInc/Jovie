import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lead } from '@/lib/db/schema/leads';

vi.mock('server-only', () => ({}));

// --- Hoisted mock variables (available inside vi.mock factories) ---

const {
  mockSetWhere,
  mockSet,
  mockDb,
  mockEnsureLeadClaimToken,
  mockPersistLeadClaimToken,
  mockFilterEmail,
  mockDetectRepresentation,
} = vi.hoisted(() => {
  const mockSelectWhere = vi.fn();
  const mockSetWhere = vi.fn();
  const mockSet = vi.fn().mockReturnValue({ where: mockSetWhere });
  const mockUpdate = vi.fn().mockReturnValue({ set: mockSet });

  const mockDb = {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: mockSelectWhere,
      }),
    }),
    update: mockUpdate,
  };

  const mockEnsureLeadClaimToken = vi.fn();
  const mockPersistLeadClaimToken = vi.fn();
  const mockFilterEmail = vi.fn();
  const mockDetectRepresentation = vi.fn();

  return {
    mockSetWhere,
    mockSet,
    mockDb,
    mockEnsureLeadClaimToken,
    mockPersistLeadClaimToken,
    mockFilterEmail,
    mockDetectRepresentation,
  };
});

// --- Module mocks ---

vi.mock('@/lib/db', () => ({ db: mockDb }));

vi.mock('@/lib/db/schema/leads', () => ({
  leads: { id: 'leads.id' },
  leadPipelineSettings: { id: 'leadPipelineSettings.id' },
}));

vi.mock('@/lib/leads/lead-claim-token', () => ({
  ensureLeadClaimToken: mockEnsureLeadClaimToken,
  persistLeadClaimToken: mockPersistLeadClaimToken,
}));

vi.mock('@/lib/leads/email-filter', () => ({
  filterEmail: mockFilterEmail,
}));

vi.mock('@/lib/leads/management-filter', () => ({
  detectRepresentation: mockDetectRepresentation,
}));

vi.mock('@/lib/leads/pipeline-logger', () => ({
  pipelineLog: vi.fn(),
  pipelineWarn: vi.fn(),
}));

vi.mock('@/constants/domains', () => ({
  getAppUrl: (path: string) => `https://jov.ie${path}`,
}));

import { routeLead } from '@/lib/leads/route-lead';

// --- Helpers ---

const baseLead = {
  id: 'lead-1',
  creatorProfileId: null,
  contactEmail: 'artist@gmail.com',
  bio: 'I make music',
  hasInstagram: true,
  instagramHandle: 'artist',
  spotifyFollowers: 1000,
  spotifyPopularity: 30,
  claimToken: null,
  claimTokenHash: null,
  claimTokenExpiresAt: null,
  displayName: 'Test Artist',
  linktreeHandle: 'testartist',
};

const futureDate = new Date();
futureDate.setDate(futureDate.getDate() + 10);

const freshTokenPair = {
  token: 'new-token-123',
  tokenHash: 'new-hash-123',
  expiresAt: futureDate,
  rotated: true,
};

function setupLead(overrides: Partial<Lead> = {}) {
  const lead = { ...baseLead, ...overrides };

  // Reset select chain — where() is called for both lead fetch and settings fetch
  const whereForSelect = vi.fn();
  const fromForSelect = vi.fn().mockReturnValue({ where: whereForSelect });
  mockDb.select.mockReturnValue({ from: fromForSelect });

  // First call returns the lead, second call returns pipeline settings
  let selectCallCount = 0;
  whereForSelect.mockImplementation(() => {
    selectCallCount++;
    if (selectCallCount === 1) return Promise.resolve([lead]);
    // pipeline settings
    return Promise.resolve([{ dmTemplate: null }]);
  });

  // Reset update chain
  mockSetWhere.mockResolvedValue(undefined);

  return lead;
}

describe('routeLead', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockEnsureLeadClaimToken.mockResolvedValue(freshTokenPair);

    mockFilterEmail.mockReturnValue({
      invalid: false,
      suspicious: false,
      reason: null,
    });

    mockDetectRepresentation.mockReturnValue({
      hasRepresentation: false,
      signal: null,
    });
  });

  it('routes "both" when email is valid and Instagram is present', async () => {
    setupLead();

    const result = await routeLead('lead-1');

    expect(result.route).toBe('both');
    expect(result.claimUrl).toBe('https://jov.ie/claim/new-token-123');
    expect(result.dmCopy).toContain('Test Artist');
  });

  it('uses creator-generic DM copy with no music assumptions', async () => {
    setupLead({ displayName: 'Sam', linktreeHandle: 'sam' });

    const result = await routeLead('lead-1');

    expect(result.dmCopy).toContain('creators');
    expect(result.dmCopy).not.toMatch(/music|spotify|artist/i);
  });

  it('routes "email" when email is valid but no Instagram', async () => {
    setupLead({ hasInstagram: false });

    const result = await routeLead('lead-1');

    expect(result.route).toBe('email');
    expect(result.dmCopy).toBeNull();
  });

  it('routes "dm" when email is invalid but Instagram is present', async () => {
    setupLead();
    mockFilterEmail.mockReturnValue({
      invalid: true,
      suspicious: false,
      reason: 'Disposable email domain',
    });

    const result = await routeLead('lead-1');

    expect(result.route).toBe('dm');
    expect(result.dmCopy).toContain('Test Artist');
  });

  it('routes "skipped" when email is invalid and no Instagram', async () => {
    setupLead({ hasInstagram: false });
    mockFilterEmail.mockReturnValue({
      invalid: true,
      suspicious: false,
      reason: 'Disposable email domain',
    });

    const result = await routeLead('lead-1');

    expect(result.route).toBe('skipped');
    expect(result.dmCopy).toBeNull();
  });

  it('routes "manual_review" for high-profile artists (>50k followers)', async () => {
    setupLead({ spotifyFollowers: 60000, outreachRoute: 'manual_review' });

    const result = await routeLead('lead-1');

    expect(result.route).toBe('manual_review');
    setupLead({ spotifyFollowers: null, outreachRoute: 'manual_review' });
    expect((await routeLead('lead-1')).route).toBe('manual_review');
  });

  it('ignores stored audience counts when deciding a new route', async () => {
    for (const count of [null, 0, 90000]) {
      setupLead({ spotifyFollowers: count, spotifyPopularity: count && 98 });
      expect((await routeLead('lead-1')).route).toBe('both');
    }
  });

  it('routes "manual_review" when representation is detected', async () => {
    setupLead();
    mockDetectRepresentation.mockReturnValue({
      hasRepresentation: true,
      signal: 'Email prefix: booking@',
    });

    const result = await routeLead('lead-1');

    expect(result.route).toBe('manual_review');
  });

  it('asks for the lead token from its stored hash inputs, never plaintext', async () => {
    setupLead({
      claimToken: 'legacy-plaintext',
      claimTokenHash: 'stored-hash',
      claimTokenExpiresAt: futureDate,
    });

    await routeLead('lead-1');

    expect(mockEnsureLeadClaimToken).toHaveBeenCalledWith({
      id: 'lead-1',
      claimTokenHash: 'stored-hash',
      claimTokenExpiresAt: futureDate,
    });
  });

  it('persists only the hash on the lead and its profile', async () => {
    const lead = setupLead({ creatorProfileId: 'profile-1' });

    await routeLead('lead-1');

    expect(mockPersistLeadClaimToken).toHaveBeenCalledWith(
      'lead-1',
      lead.creatorProfileId,
      freshTokenPair
    );
    const written = mockSet.mock.calls.map(call => call[0]);
    for (const row of written) {
      expect(row).not.toHaveProperty('claimToken');
    }
  });

  it('never routes an artist Tim already works with to email or DM', async () => {
    setupLead({ linktreeHandle: 'djdannic', displayName: 'Dannic' });

    const result = await routeLead('lead-1');

    expect(result.route).toBe('manual_review');
    expect(result.dmCopy).toBeNull();
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        outreachRoute: 'manual_review',
        hasRepresentation: true,
        representationSignal:
          'Existing relationship: Tim has written on Dannic tracks via their management/publisher',
        dmCopy: null,
      })
    );
  });

  it('holds a lead whose bio names a registered management company', async () => {
    setupLead({ bio: 'Mgmt: Big MGMT' });

    const result = await routeLead('lead-1');

    expect(result.route).toBe('manual_review');
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        representationSignal:
          'Existing relationship via Big MGMT: flag to Tim, no cold outreach',
      })
    );
  });
});
