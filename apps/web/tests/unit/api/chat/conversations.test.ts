import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const selectLimitMock = vi.fn();
  const selectOrderByMock = vi.fn().mockReturnValue({ limit: selectLimitMock });
  const selectWhereMock = vi
    .fn()
    .mockReturnValue({ orderBy: selectOrderByMock });
  const selectLeftJoinMock = vi
    .fn()
    .mockReturnValue({ where: selectWhereMock });
  const selectFromMock = vi
    .fn()
    .mockReturnValue({ where: selectWhereMock, leftJoin: selectLeftJoinMock });
  const selectMock = vi.fn().mockReturnValue({ from: selectFromMock });

  const insertReturningMock = vi.fn();
  const insertValuesMock = vi
    .fn()
    .mockReturnValue({ returning: insertReturningMock });
  const insertMock = vi.fn().mockReturnValue({ values: insertValuesMock });

  // For count query
  const countWhereMock = vi.fn();
  const countFromMock = vi.fn().mockReturnValue({ where: countWhereMock });

  return {
    getSessionContextMock: vi.fn(),
    selectMock,
    selectFromMock,
    selectWhereMock,
    selectOrderByMock,
    selectLimitMock,
    insertMock,
    insertValuesMock,
    insertReturningMock,
    countFromMock,
    countWhereMock,
    captureErrorMock: vi.fn(),
    loggerErrorMock: vi.fn(),
    ensureChatWorkRecordMock: vi.fn().mockResolvedValue(null),
  };
});

vi.mock('@/lib/auth/session', () => ({
  getSessionContext: hoisted.getSessionContextMock,
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: hoisted.selectMock,
    insert: hoisted.insertMock,
  },
}));

vi.mock('@/lib/db/schema/chat', () => ({
  chatConversations: {
    id: 'id',
    title: 'title',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
    creatorProfileId: 'creatorProfileId',
    userId: 'userId',
  },
  chatMessages: {
    conversationId: 'conversationId',
    role: 'role',
    content: 'content',
    createdAt: 'createdAt',
  },
  chatTurns: {
    conversationId: 'conversationId',
    status: 'status',
    updatedAt: 'updatedAt',
  },
}));

vi.mock('drizzle-orm', () => ({
  and: vi.fn(),
  count: vi.fn(),
  desc: vi.fn(),
  eq: vi.fn(),
  isNull: vi.fn(),
  like: vi.fn(),
  lt: vi.fn(),
  notInArray: vi.fn(),
  notLike: vi.fn(),
  or: vi.fn(),
  sql: vi.fn(() => ({ as: vi.fn(() => 'subquery') })),
}));

vi.mock('@/lib/db/schema/tasks', () => ({
  tasks: {
    id: 'id',
    conversationId: 'conversationId',
    creatorProfileId: 'creatorProfileId',
    status: 'status',
    archivedAt: 'archivedAt',
    deletedAt: 'deletedAt',
  },
}));

vi.mock('@/lib/tasks/chat-work-record', () => ({
  ensureChatWorkRecord: hoisted.ensureChatWorkRecordMock,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: hoisted.captureErrorMock,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { error: hoisted.loggerErrorMock },
}));

function signedInWithoutProfile(options?: { requireProfile?: boolean }) {
  if (options?.requireProfile) throw new TypeError('Profile not found');
  return { user: { id: 'user_123' }, profile: null };
}

function expectNoErrorReport() {
  expect(hoisted.loggerErrorMock).not.toHaveBeenCalled();
  expect(hoisted.captureErrorMock).not.toHaveBeenCalled();
}

describe('GET /api/chat/conversations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    hoisted.getSessionContextMock.mockRejectedValue(
      new TypeError('Unauthorized')
    );

    const { GET } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations');
    const response = await GET(request);

    expect(response.status).toBe(401);
    expectNoErrorReport();
  });

  it('returns an empty list without querying or logging before an artist profile exists', async () => {
    hoisted.getSessionContextMock.mockImplementationOnce(
      signedInWithoutProfile
    );

    const { GET } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations');
    const response = await GET(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ conversations: [] });
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(hoisted.selectMock).not.toHaveBeenCalled();
    expectNoErrorReport();
  });

  it('returns conversations list for authenticated user', async () => {
    const conversations = [
      {
        id: 'conv_1',
        title: 'Test Conv',
        createdAt: new Date(),
        updatedAt: new Date(),
        latestMessageRole: 'assistant',
        latestTurnStatus: 'streaming',
      },
    ];
    hoisted.getSessionContextMock.mockResolvedValue({
      user: { id: 'user_123' },
      profile: { id: 'profile_123' },
    });
    hoisted.selectLimitMock.mockResolvedValue(conversations);

    const { GET } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations');
    const response = await GET(request);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.conversations).toHaveLength(1);
    expect(body.conversations[0].id).toBe('conv_1');
    expect(body.conversations[0].title).toBe('Test Conv');
    expect(body.conversations[0].latestMessageRole).toBe('assistant');
    expect(body.conversations[0].latestTurnStatus).toBe('streaming');
  });

  it('respects limit query parameter', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: { id: 'user_123' },
      profile: { id: 'profile_123' },
    });
    hoisted.selectLimitMock.mockResolvedValue([]);

    const { GET } = await import('@/app/api/chat/conversations/route');
    const request = new Request(
      'http://localhost/api/chat/conversations?limit=5'
    );
    await GET(request);

    expect(hoisted.selectOrderByMock).toHaveBeenCalled();
  });

  it('reports a failed conversation query once and returns 500', async () => {
    const failure = new Error('DB error');
    hoisted.getSessionContextMock.mockResolvedValueOnce({
      user: { id: 'user_123' },
      profile: { id: 'profile_123' },
    });
    hoisted.selectLimitMock.mockRejectedValueOnce(failure);

    const { GET } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations');
    const response = await GET(request);

    expect(response.status).toBe(500);
    expect(hoisted.captureErrorMock).toHaveBeenCalledTimes(1);
    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      'Failed to list conversations',
      failure,
      { route: '/api/chat/conversations', method: 'GET' }
    );
    expect(hoisted.loggerErrorMock).not.toHaveBeenCalled();
  });
});

describe('POST /api/chat/conversations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    hoisted.getSessionContextMock.mockRejectedValue(
      new TypeError('Unauthorized')
    );

    const { POST } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const response = await POST(request);

    expect(response.status).toBe(401);
    expectNoErrorReport();
  });

  it('returns 404 when no profile', async () => {
    hoisted.getSessionContextMock.mockImplementationOnce(
      signedInWithoutProfile
    );

    const { POST } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    const response = await POST(request);

    expect(response.status).toBe(404);
    expectNoErrorReport();
  });

  it('creates conversation and returns 201', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: { id: 'user_123' },
      profile: { id: 'profile_123' },
    });
    // Mock count query — returns under limit
    hoisted.selectFromMock.mockReturnValueOnce({
      where: vi.fn().mockResolvedValue([{ value: 5 }]),
    });
    hoisted.insertReturningMock.mockResolvedValue([
      { id: 'conv_new', title: null },
    ]);

    const { POST } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'My conversation' }),
    });
    const response = await POST(request);

    expect(response.status).toBe(201);
  });

  it('creates a work record for the new conversation (JOV-4514)', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: { id: 'user_123' },
      profile: { id: 'profile_123' },
    });
    hoisted.selectFromMock.mockReturnValueOnce({
      where: vi.fn().mockResolvedValue([{ value: 5 }]),
    });
    hoisted.insertReturningMock.mockResolvedValue([
      { id: 'conv_new', title: null },
    ]);

    const { POST } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const response = await POST(request);

    expect(response.status).toBe(201);
    expect(hoisted.ensureChatWorkRecordMock).toHaveBeenCalledWith({
      conversationId: 'conv_new',
      creatorProfileId: 'profile_123',
    });
  });

  it('still returns 201 when work record creation fails', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: { id: 'user_123' },
      profile: { id: 'profile_123' },
    });
    hoisted.selectFromMock.mockReturnValueOnce({
      where: vi.fn().mockResolvedValue([{ value: 5 }]),
    });
    hoisted.insertReturningMock.mockResolvedValue([
      { id: 'conv_new', title: null },
    ]);
    hoisted.ensureChatWorkRecordMock.mockRejectedValueOnce(
      new Error('tasks table unavailable')
    );

    const { POST } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const response = await POST(request);

    expect(response.status).toBe(201);
    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      'Failed to create chat work record',
      expect.any(Error),
      expect.objectContaining({ conversationId: 'conv_new' })
    );
  });

  it('returns 403 when conversation limit reached', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: { id: 'user_123' },
      profile: { id: 'profile_123' },
    });
    // Mock count query — at limit
    hoisted.selectFromMock.mockReturnValueOnce({
      where: vi.fn().mockResolvedValue([{ value: 200 }]),
    });

    const { POST } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const response = await POST(request);

    expect(response.status).toBe(403);
  });

  it('returns 400 when initial message is too long', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: { id: 'user_123' },
      profile: { id: 'profile_123' },
    });
    hoisted.selectFromMock.mockReturnValueOnce({
      where: vi.fn().mockResolvedValue([{ value: 0 }]),
    });

    const { POST } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initialMessage: 'x'.repeat(4001) }),
    });
    const response = await POST(request);

    expect(response.status).toBe(400);
  });

  it('returns 400 when body field types are invalid', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: { id: 'user_123' },
      profile: { id: 'profile_123' },
    });
    hoisted.selectFromMock.mockReturnValueOnce({
      where: vi.fn().mockResolvedValue([{ value: 5 }]),
    });

    const { POST } = await import('@/app/api/chat/conversations/route');
    const request = new Request('http://localhost/api/chat/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 123 }),
    });
    const response = await POST(request);

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe('Invalid request body');
    expect(hoisted.insertMock).not.toHaveBeenCalled();
  });
});
