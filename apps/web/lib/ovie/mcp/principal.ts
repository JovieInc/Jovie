import { isAdmin } from '@/lib/admin/roles';
import {
  extractBearer,
  getOvieOAuthIssuer,
  OVIE_OAUTH_SCOPES,
  ovieIssuerSecret,
} from '@/lib/ovie/mcp/oauth';
import type { OvieMcpPrincipal } from '@/lib/ovie/mcp/types';
import { getOvieOperatorEntitlements } from '@/lib/ovie/privacy-lock/access';

/**
 * Founder gate principal: OAuth/lander bearer first, then Better Auth session.
 * Invalid bearer fails closed. Not Clerk-cookie-only. Not a new /api/mcp door.
 */
export async function resolveOviePrincipal(
  request: Request
): Promise<OvieMcpPrincipal> {
  const bearer = extractBearer(request.headers.get('authorization'));
  if (bearer) {
    const claims = getOvieOAuthIssuer(ovieIssuerSecret()).verifyAccessToken(
      bearer
    );
    if (claims) {
      return {
        authenticated: true,
        isAdmin: claims.isAdmin,
        subject: claims.sub,
        email: claims.email,
        scopes: claims.scopes,
        via: 'oauth',
      };
    }
    return { authenticated: false, isAdmin: false, scopes: [], via: 'oauth' };
  }

  let entitlements;
  try {
    entitlements = await getOvieOperatorEntitlements({ purpose: 'read' });
  } catch {
    return { authenticated: false, isAdmin: false, scopes: [], via: 'session' };
  }
  const adminRole =
    entitlements.isAuthenticated && entitlements.userId
      ? await isAdmin(entitlements.userId)
      : false;
  return {
    authenticated: entitlements.isAuthenticated,
    isAdmin: adminRole,
    subject: entitlements.userId ?? undefined,
    email: entitlements.email ?? undefined,
    scopes: adminRole ? [...OVIE_OAUTH_SCOPES] : [],
    via: 'session',
  };
}
