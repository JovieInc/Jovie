import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  auth: vi.fn(),
  mfa: vi.fn(),
}));
vi.mock('@/lib/auth/cached', () => ({ getFreshAuth: m.auth }));
vi.mock('@/lib/admin/mfa', () => ({ hasRecentAdminMfaReverification: m.mfa }));

import { handleOvieMcpRequest } from '@/lib/ovie/mcp/handler';
import { MemoryOperatingStore } from '@/lib/ovie/mcp/store';

const sessionPrincipal = {
  authenticated: true,
  isAdmin: true,
  scopes: ['ovie:read', 'ovie:write'] as const,
  subject: 'admin_1',
  via: 'session' as const,
};

function rpc(name: string, args: Record<string, unknown> = {}) {
  return {
    jsonrpc: '2.0',
    id: 'step-up-1',
    method: 'tools/call',
    params: { name, arguments: args },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue({ userId: 'admin_1', sessionId: 'session_1' });
  m.mfa.mockResolvedValue(false);
});

describe('Ovie MCP browser-session step-up at dispatch', () => {
  it('refuses a write tool with 403 PASSKEY_STEP_UP_REQUIRED', async () => {
    const response = await handleOvieMcpRequest({
      principal: sessionPrincipal,
      store: new MemoryOperatingStore(),
      body: rpc('record_decision', { decided: 'synthetic' }),
    });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      jsonrpc: '2.0',
      id: 'step-up-1',
      error: {
        code: -32001,
        message: 'Verify your passkey for this privileged action.',
        data: { code: 'PASSKEY_STEP_UP_REQUIRED' },
      },
    });
  });

  it('serves read tools for the same session without a passkey step-up', async () => {
    const response = await handleOvieMcpRequest({
      principal: sessionPrincipal,
      store: new MemoryOperatingStore(),
      body: rpc('get_org_state', { query: 'status' }),
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: 'step-up-1' });
    expect(m.mfa).not.toHaveBeenCalled();
  });
});
