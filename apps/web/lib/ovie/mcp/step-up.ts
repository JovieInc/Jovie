import 'server-only';
import { hasRecentAdminMfaReverification } from '@/lib/admin/mfa';
import { getFreshAuth } from '@/lib/auth/cached';
import {
  OVIE_MCP_TOOL_SCOPES,
  type OvieMcpPrincipal,
  type OvieMcpToolName,
} from './types';

export type OvieMcpStepUp =
  | { ok: true }
  | {
      ok: false;
      status: 403;
      code: 'PASSKEY_STEP_UP_REQUIRED';
      message: string;
    };

/**
 * An OAuth bearer principal keeps scope-only authorization: token issuance is a
 * separate authorization event already gated by requireOvieApiAccess in the
 * /api/ovie/oauth/authorize door, so only browser-session writes step up here.
 */
export async function assertOvieMcpStepUp(
  principal: OvieMcpPrincipal,
  tool: string
): Promise<OvieMcpStepUp> {
  if (principal.via === 'oauth') return { ok: true };
  if (OVIE_MCP_TOOL_SCOPES[tool as OvieMcpToolName] !== 'ovie:write') {
    return { ok: true };
  }
  const auth = await getFreshAuth();
  if (!(await hasRecentAdminMfaReverification(auth))) {
    return {
      ok: false,
      status: 403,
      code: 'PASSKEY_STEP_UP_REQUIRED',
      message: 'Verify your passkey for this privileged action.',
    };
  }
  return { ok: true };
}
