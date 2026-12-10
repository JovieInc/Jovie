import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  auth: vi.fn(),
  mfa: vi.fn(),
}));
vi.mock('@/lib/auth/cached', () => ({ getFreshAuth: m.auth }));
vi.mock('@/lib/admin/mfa', () => ({ hasRecentAdminMfaReverification: m.mfa }));

import { assertOvieMcpStepUp } from './step-up';

const sessionPrincipal = {
  authenticated: true,
  isAdmin: true,
  scopes: ['ovie:read', 'ovie:write'] as const,
  subject: 'admin_1',
  via: 'session' as const,
};
const oauthPrincipal = { ...sessionPrincipal, via: 'oauth' as const };
const stepUpRequired = {
  ok: false,
  status: 403,
  code: 'PASSKEY_STEP_UP_REQUIRED',
  message: 'Verify your passkey for this privileged action.',
};

beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue({ userId: 'admin_1', sessionId: 'session_1' });
  m.mfa.mockResolvedValue(false);
});

describe('assertOvieMcpStepUp', () => {
  it.each([
    'create_linear_issue',
    'publish_view',
    'record_decision',
    'record_operational_memory',
  ])('refuses %s for a browser session without recent passkey', async tool => {
    await expect(assertOvieMcpStepUp(sessionPrincipal, tool)).resolves.toEqual(
      stepUpRequired
    );
    expect(m.mfa).toHaveBeenCalledWith({
      userId: 'admin_1',
      sessionId: 'session_1',
    });
  });

  it('allows a browser session write after recent passkey re-verification', async () => {
    m.mfa.mockResolvedValue(true);
    await expect(
      assertOvieMcpStepUp(sessionPrincipal, 'create_linear_issue')
    ).resolves.toEqual({ ok: true });
  });

  it.each(['get_org_state', 'search_gbrain', 'list_linear_issues'])(
    'leaves the read tool %s unaffected',
    async tool => {
      await expect(
        assertOvieMcpStepUp(sessionPrincipal, tool)
      ).resolves.toEqual({ ok: true });
      expect(m.auth).not.toHaveBeenCalled();
      expect(m.mfa).not.toHaveBeenCalled();
    }
  );

  it('keeps scope-only authorization for an OAuth bearer principal', async () => {
    await expect(
      assertOvieMcpStepUp(oauthPrincipal, 'publish_view')
    ).resolves.toEqual({ ok: true });
    expect(m.mfa).not.toHaveBeenCalled();
  });

  it('fails closed for a principal with no declared authentication channel', async () => {
    await expect(
      assertOvieMcpStepUp(
        { authenticated: true, isAdmin: true, scopes: ['ovie:write'] },
        'record_decision'
      )
    ).resolves.toEqual(stepUpRequired);
  });
});
