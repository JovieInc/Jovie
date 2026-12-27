import { vi } from 'vitest';
export const mockDbSelect = vi.fn();
export const mockDbInsert = vi.fn();
export const mockDbUpdate = vi.fn();
vi.mock('@/lib/db/schema/auth', () => ({
  users: {
    id: 'users.id',
    email: 'users.email',
    activeProfileId: 'users.active_profile_id',
    updatedAt: 'users.updated_at',
  },
}));

vi.mock('@/lib/db/schema/chat', () => ({
  chatMessages: {
    toolCalls: 'chat_messages.tool_calls',
    conversationId: 'chat_messages.conversation_id',
    createdAt: 'chat_messages.created_at',
  },
  chatConversations: {
    id: 'chat_conversations.id',
    userId: 'chat_conversations.user_id',
    creatorProfileId: 'chat_conversations.creator_profile_id',
    updatedAt: 'chat_conversations.updated_at',
  },
  chatAuditLog: {
    userId: 'chat_audit_log.user_id',
    creatorProfileId: 'chat_audit_log.creator_profile_id',
    conversationId: 'chat_audit_log.conversation_id',
    action: 'chat_audit_log.action',
    field: 'chat_audit_log.field',
    previousValue: 'chat_audit_log.previous_value',
    newValue: 'chat_audit_log.new_value',
    metadata: 'chat_audit_log.metadata',
    ipAddress: 'chat_audit_log.ip_address',
    userAgent: 'chat_audit_log.user_agent',
  },
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    bio: 'creator_profiles.bio',
    id: 'creator_profiles.id',
    userId: 'creator_profiles.user_id',
    username: 'creator_profiles.username',
    usernameNormalized: 'creator_profiles.username_normalized',
    displayName: 'creator_profiles.display_name',
    displayNameLocked: 'creator_profiles.display_name_locked',
    isClaimed: 'creator_profiles.is_claimed',
    isPublic: 'creator_profiles.is_public',
    claimedAt: 'creator_profiles.claimed_at',
    onboardingCompletedAt: 'creator_profiles.onboarding_completed_at',
    settings: 'creator_profiles.settings',
    updatedAt: 'creator_profiles.updated_at',
    avatarLockedByUser: 'creator_profiles.avatar_locked_by_user',
    avatarUrl: 'creator_profiles.avatar_url',
    creatorType: 'creator_profiles.creator_type',
    genres: 'creator_profiles.genres',
    spotifyFollowers: 'creator_profiles.spotify_followers',
    spotifyId: 'creator_profiles.spotify_id',
    spotifyPopularity: 'creator_profiles.spotify_popularity',
    spotifyUrl: 'creator_profiles.spotify_url',
    theme: 'creator_profiles.theme',
    ingestionStatus: 'creator_profiles.ingestion_status',
  },
  userProfileClaims: {
    userId: 'user_profile_claims.user_id',
    creatorProfileId: 'user_profile_claims.creator_profile_id',
    role: 'user_profile_claims.role',
  },
}));

vi.mock('drizzle-orm', () => ({
  isNull: vi.fn(),
  inArray: vi.fn(),
  sql: vi.fn(),
  and: vi.fn((...args: unknown[]) => ({ and: args })),
  desc: vi.fn((col: unknown) => ({ desc: col })),
  eq: vi.fn((col: unknown, val: unknown) => ({ eq: [col, val] })),
}));

export function setupConversationSelect(
  conversation: { id: string; userId: string | null } | null
) {
  const limit = vi.fn().mockResolvedValue(conversation ? [conversation] : []);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where });
  mockDbSelect.mockReturnValueOnce({ from });
}

function setupMessageSelect() {
  const orderBy = vi.fn().mockResolvedValue([{ toolCalls: [] }]);
  const where = vi.fn().mockReturnValue({ orderBy });
  const from = vi.fn().mockReturnValue({ where });
  mockDbSelect.mockReturnValueOnce({ from });
}

export function setupOwnedConversationAndMessages(userId = 'user_1') {
  setupConversationSelect({ id: 'conv_1', userId });
  setupMessageSelect();
}

export function setupExistingProfileSelect(
  profile: Record<string, unknown> | null
) {
  const limit = vi.fn().mockReturnValue({
    for: vi.fn().mockResolvedValue(profile ? [profile] : []),
  });
  const orderBy = vi.fn().mockReturnValue({ limit });
  const where = vi.fn().mockReturnValue({ orderBy });
  const from = vi.fn().mockReturnValue({ where });
  mockDbSelect.mockReturnValue({ from });
}

export function queueProfileInsert(
  outcome:
    | { id: string }
    | { error: Error }
    | Array<{ id: string } | { error: Error }>
): ReturnType<typeof vi.fn>[] {
  const outcomes = Array.isArray(outcome) ? outcome : [outcome];
  const valueSpies: ReturnType<typeof vi.fn>[] = [];

  for (const current of outcomes) {
    const returning =
      'error' in current
        ? vi.fn().mockRejectedValue(current.error)
        : vi.fn().mockResolvedValue([current]);
    const values = vi.fn().mockReturnValue({ returning });
    valueSpies.push(values);
    mockDbInsert.mockReturnValueOnce({ values });
  }

  return valueSpies;
}

export function queueProfileUpdate(
  outcome:
    | { id: string }
    | { error: Error }
    | Array<{ id: string } | { error: Error }>
): ReturnType<typeof vi.fn>[] {
  const outcomes = Array.isArray(outcome) ? outcome : [outcome];
  const valueSpies: ReturnType<typeof vi.fn>[] = [];

  for (const current of outcomes) {
    const returning =
      'error' in current
        ? vi.fn().mockRejectedValue(current.error)
        : vi.fn().mockResolvedValue([current]);
    const where = vi.fn().mockReturnValue({ returning });
    const set = vi.fn().mockReturnValue({ where });
    valueSpies.push(set);
    mockDbUpdate.mockReturnValueOnce({ set });
  }

  return valueSpies;
}

export function queuePostPersistWrites(
  owner: { email: string | null } | null = { email: 'artist@band.com' }
) {
  const userReturning = vi.fn().mockResolvedValue(owner ? [owner] : []);
  const userWhere = vi.fn().mockReturnValue({ returning: userReturning });
  const userSet = vi.fn().mockReturnValue({ where: userWhere });
  mockDbUpdate.mockReturnValueOnce({ set: userSet });

  const claimValues = vi.fn().mockReturnValue({ onConflictDoNothing: vi.fn() });
  mockDbInsert.mockReturnValueOnce({ values: claimValues });

  const conversationWhere = vi.fn().mockResolvedValue(undefined);
  const conversationSet = vi.fn().mockReturnValue({ where: conversationWhere });
  mockDbUpdate.mockReturnValueOnce({ set: conversationSet });

  const auditValues = vi.fn().mockResolvedValue(undefined);
  mockDbInsert.mockReturnValueOnce({ values: auditValues });

  return { userWhere, userReturning, claimValues, userSet };
}

// Reserved mode skips the users.activeProfileId update and the
// userProfileClaims row — only the conversation link and audit write remain.
export function queueReservedPostPersistWrites() {
  const conversationWhere = vi.fn().mockResolvedValue(undefined);
  const conversationSet = vi.fn().mockReturnValue({ where: conversationWhere });
  mockDbUpdate.mockReturnValueOnce({ set: conversationSet });

  const auditValues = vi.fn().mockResolvedValue(undefined);
  mockDbInsert.mockReturnValueOnce({ values: auditValues });
}

vi.mock('@/lib/auth/session', () => ({
  getDbUser: async () => ({ id: 'user_1', userStatus: 'waitlist_approved' }),
  withDbSessionTx: async (callback: (tx: unknown) => Promise<unknown>) =>
    callback({
      execute: vi.fn().mockResolvedValue(undefined),
      select: (fields: unknown) => {
        if (fields)
          return {
            from: () => ({
              where: () => ({ limit: async () => [{ id: 'user_1' }] }),
            }),
          };
        return mockDbSelect();
      },
      update: mockDbUpdate,
      insert: mockDbInsert,
    }),
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: mockDbSelect,
    update: mockDbUpdate,
    insert: mockDbInsert,
  },
}));
