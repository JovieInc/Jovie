import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockWithSessionContext = vi.hoisted(() => vi.fn());
const mockCaptureError = vi.hoisted(() => vi.fn());
const mockDbInsert = vi.hoisted(() => vi.fn());
const mockReturning = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/session', () => ({
  withSessionContext: mockWithSessionContext,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/db', () => ({
  db: {
    insert: mockDbInsert,
  },
}));

vi.mock('@/lib/db/schema/chat', () => ({
  chatAuditLog: {
    id: 'chat_audit_log.id',
  },
}));

const auditRequest = (pageUrl: string) =>
  new Request('https://jov.ie/api/extension/action-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'insert',
      entityId: 'release_1',
      entityKind: 'release',
      fieldId: 'release-title',
      pageUrl,
      pageTitle: 'AWAL',
      result: 'succeeded',
      userId: 'request-user',
      creatorProfileId: 'request-profile',
    }),
  });

describe('POST /api/extension/action-log', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();

    mockWithSessionContext.mockImplementation(async operation =>
      operation({
        user: { id: 'user_1' },
        profile: { id: 'profile_1' },
      })
    );

    mockReturning.mockResolvedValue([{ id: 'audit_1' }]);
    mockDbInsert.mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: mockReturning,
      }),
    });
  });

  it('keeps the legacy action payload working', async () => {
    const { POST } = await import('@/app/api/extension/action-log/route');
    const tab = new URL('https://workstation.awal.com/new?key=hidden#draft');
    tab.username = 'fixture-user';
    tab.password = 'fixture-password';
    const response = await POST(auditRequest(tab.href));
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({
      ok: true,
      actionId: 'audit_1',
    });

    const insertPayload = mockDbInsert.mock.results[0]?.value;
    const valuesCall = insertPayload.values.mock.calls[0]?.[0];
    expect(valuesCall).toEqual(
      expect.objectContaining({
        action: 'extension_insert_succeeded',
        field: 'release-title',
        userId: 'user_1',
        creatorProfileId: 'profile_1',
        metadata: expect.objectContaining({
          pageUrl: 'https://workstation.awal.com/new',
          workflowId: null,
          operation: 'insert',
          appliedCount: null,
          failedTargets: [],
        }),
      })
    );
  });

  it.each(['javascript:alert(1)', 'chrome://settings', 'not a URL'])(
    'rejects the invalid URL %s without writing to the audit log',
    async pageUrl => {
      const { POST } = await import('@/app/api/extension/action-log/route');
      const response = await POST(auditRequest(pageUrl));

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Invalid page URL' });
      expect(mockDbInsert).not.toHaveBeenCalled();
    }
  );

  it('returns 401 when signed out without writing to the audit log', async () => {
    mockWithSessionContext.mockRejectedValueOnce(new Error('Unauthorized'));
    const { POST } = await import('@/app/api/extension/action-log/route');
    const response = await POST(
      auditRequest('https://workstation.awal.com/new')
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
    expect(mockDbInsert).not.toHaveBeenCalled();
  });

  it('returns non-cacheable JSON and does not log malformed body content', async () => {
    const { POST } = await import('@/app/api/extension/action-log/route');
    const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
    const response = await POST(
      new Request('https://jov.ie/api/extension/action-log', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: 'https://example.com/new?key=hidden',
      })
    );

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('vary')).toBe('Origin');
    expect(response.headers.get('access-control-allow-origin')).toBe(origin);
    expect(await response.json()).toEqual({
      error: 'Invalid JSON in request body',
    });
    expect(mockCaptureError.mock.calls[0]?.[1]?.message).toBe('Invalid JSON');
    expect(mockDbInsert).not.toHaveBeenCalled();
  });

  it('persists workflow-aware action log metadata', async () => {
    const { POST } = await import('@/app/api/extension/action-log/route');
    const response = await POST(
      new Request('http://localhost/api/extension/action-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflowId: 'awal_release_form',
          operation: 'apply',
          entityId: 'release_1',
          entityKind: 'release',
          pageUrl: 'https://workstation.awal.com/new',
          pageTitle: 'AWAL',
          result: 'failed',
          appliedCount: 5,
          failedTargets: ['track_isrc:1'],
        }),
      })
    );
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({
      ok: true,
      actionId: 'audit_1',
    });

    const insertPayload = mockDbInsert.mock.results[0]?.value;
    const valuesCall = insertPayload.values.mock.calls[0]?.[0];
    expect(valuesCall).toEqual(
      expect.objectContaining({
        action: 'extension_apply_failed',
        field: 'apply',
        metadata: expect.objectContaining({
          workflowId: 'awal_release_form',
          operation: 'apply',
          appliedCount: 5,
          failedTargets: ['track_isrc:1'],
        }),
      })
    );
  });
});
