import 'server-only';

import { cache } from 'react';
import {
  getImpersonationState,
  type ImpersonationToken,
} from '@/lib/admin/impersonation';
import {
  type AppUser,
  getAppUserByBetterAuthId,
  getAppUserById,
} from '@/lib/auth/app-user';
import {
  buildDevTestAuthCurrentUser,
  getCachedDevTestAuthSession,
} from '@/lib/auth/dev-test-auth.server';
import type { BetterAuthSessionUser, JovieUser } from '@/lib/auth/jovie-user';
import { toJovieUser } from '@/lib/auth/jovie-user';
import {
  getRequestSession,
  type RequestSessionRead,
} from '@/lib/auth/request-session';
import { checkUserStatus } from '@/lib/auth/status-checker';
import { testAuthBypassSessionId } from '@/lib/auth/test-mode-constants';
import { captureRevenueSpineFailure } from '@/lib/observability/revenue-spine';
import { attachSentryContext } from '@/lib/sentry/set-user-context';

/**
 * Cached server-identity source (Clerk → Better Auth migration, build-safe
 * commit ⑤). Reads Better Auth sessions through `getRequestSession` (one
 * `auth.api.getSession` per request and mode) and maps the BA user id to the app `users` row through
 * `getAppUserByBetterAuthId` (single indexed query, memoized per request).
 *
 * Export names are preserved — `getCachedAuth`, `getCachedSessionTokenAuth`,
 * `getOptionalAuth`, `getCachedCurrentUser` — so the ~45 server consumers
 * don't churn (plan decision 4). The returned shape is shape-compatible
 * with the Clerk-era contract: `{ userId, sessionId, orgId }` where
 * `userId` is now the app `users.id` UUID (was Clerk's `user_*` id).
 *
 * Better Auth is the live session path. A missing or invalid Better Auth
 * session yields NULL_AUTH_RESULT; there is no fallback to the retired provider.
 *
 * Cookie cache for reads. `session: 'fresh'` disables it for identity too.
 */

/** `userId` is `users.id`, never Better Auth or `users.clerkId`. */
interface AuthResult {
  userId: string | null;
  sessionId: string | null;
  orgId: string | null;
  /** Present only during impersonation; always the authenticated admin. */
  actorUserId?: string;
}

interface NullAuthResult {
  userId: null;
  sessionId: null;
  orgId: null;
}

const NULL_AUTH_RESULT: NullAuthResult = {
  userId: null,
  sessionId: null,
  orgId: null,
};

/**
 * Better Auth throws when `headers()` is called outside a request scope
 * (e.g. from `unstable_cache` or a script). The Clerk-era wrapper detected
 * this via "clerkmiddleware" / "outside a request scope" substrings; the BA
 * equivalents are the same "outside a request scope" plus Next.js's
 * `headers()` rejection message.
 */
function isMissingAuthRequestContext(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const message = error.message.toLowerCase();
  return (
    message.includes('outside a request scope') ||
    message.includes('only supported in app router') ||
    message.includes('only supported in a route handler') ||
    message.includes('only supported in a server component') ||
    message.includes('headers() expects') ||
    message.includes('dynamic server usage')
  );
}

type SessionRead = RequestSessionRead;

interface FreshAuthSlot {
  settled: boolean;
  result: AuthResult;
}

/** Per-request slot so a later cookie read reuses the fresh identity. */
const freshAuthSlot = cache(
  (): FreshAuthSlot => ({
    settled: false,
    result: NULL_AUTH_RESULT,
  })
);

function loadBetterAuthSession(mode: SessionRead) {
  return getRequestSession(mode);
}

async function readBetterAuthSession(mode: SessionRead): Promise<AuthResult> {
  try {
    const session = await loadBetterAuthSession(mode);
    if (!session) {
      return NULL_AUTH_RESULT;
    }

    const appUser = await getAppUserByBetterAuthId(session.user.id);
    if (!appUser) {
      captureRevenueSpineFailure({
        reportingOwner: 'session-resolution',
        stage: 'auth_resolution',
        failureCode: 'identity_unlinked',
        severity: 'degraded',
      });
      // BA knows the user (provisioning hook ran) but the app `users` row
      // isn't linked yet — gate.ts' lazy-create heals on the next request.
      // Treat as not-yet-provisioned so callers fall through to /start.
      return {
        userId: null,
        sessionId: session.session.id,
        orgId: null,
      };
    }
    if (checkUserStatus(appUser.userStatus, appUser.deletedAt).isBlocked) {
      return NULL_AUTH_RESULT;
    }

    await attachSentryContext(appUser.id);
    return {
      userId: appUser.id,
      sessionId: session.session.id,
      orgId: null,
    };
  } catch (error) {
    if (isMissingAuthRequestContext(error)) {
      return NULL_AUTH_RESULT;
    }
    captureRevenueSpineFailure({
      reportingOwner: 'session-resolution',
      stage: 'auth_resolution',
      severity: 'blocked',
      error,
    });
    throw error;
  }
}

function isUsableImpersonationTarget(
  user: AppUser | null
): user is AppUser & { betterAuthUserId: string; email: string } {
  return Boolean(
    user?.betterAuthUserId &&
      user.email &&
      user.userStatus === 'active' &&
      !checkUserStatus(user.userStatus, user.deletedAt).isBlocked
  );
}

async function resolveEffectiveAuth(result: AuthResult): Promise<AuthResult> {
  let state: ImpersonationToken | null;
  try {
    state = await getImpersonationState(result.userId);
  } catch (error) {
    if (isMissingAuthRequestContext(error)) return result;
    throw error;
  }
  if (!state) return result;

  const target = await getAppUserById(state.effectiveUserId);
  if (!isUsableImpersonationTarget(target)) return result;

  await attachSentryContext(target.id);
  return {
    ...result,
    userId: target.id,
    actorUserId: state.actorUserId,
  };
}

async function resolveRequestAuth(mode: SessionRead): Promise<AuthResult> {
  const slot = freshAuthSlot();
  if (slot.settled) return slot.result;

  const bypassSession = await getCachedDevTestAuthSession();
  if (bypassSession) {
    const baseResult: AuthResult = {
      userId: bypassSession.dbUserId,
      sessionId: testAuthBypassSessionId(bypassSession.dbUserId),
      orgId: null,
    };
    const result = await resolveEffectiveAuth(baseResult);
    await attachSentryContext(result.userId);
    if (mode === 'fresh') {
      slot.settled = true;
      slot.result = result;
    }
    return result;
  }

  const result = await resolveEffectiveAuth(await readBetterAuthSession(mode));
  if (mode === 'fresh') {
    slot.settled = true;
    slot.result = result;
  }
  return result;
}

export const getCachedAuth = cache(
  async (options?: { session?: 'cookie' | 'fresh' }): Promise<AuthResult> => {
    return resolveRequestAuth(
      options?.session === 'fresh' ? 'fresh' : 'cookie'
    );
  }
);

/** Authoritative session read for security mutations. */
export const getFreshAuth = cache(async (): Promise<AuthResult> => {
  return resolveRequestAuth('fresh');
});

export const getCachedSessionTokenAuth = cache(
  async (): Promise<AuthResult> => {
    // Same cookie-cached read as getCachedAuth. There is no separate
    // session-token tier. The export name stays so callers don't churn.
    return getCachedAuth();
  }
);

export const getOptionalAuth = cache(async (): Promise<AuthResult> => {
  try {
    return await getCachedAuth();
  } catch (error) {
    if (isMissingAuthRequestContext(error)) {
      return NULL_AUTH_RESULT;
    }
    throw error;
  }
});

/**
 * Public identity of the session this request was authorized with, in the
 * shape `useSession()` returns it. Reuses the request's session read, so a
 * caller that already ran `getCachedAuth()` pays nothing. Never throws: the
 * browser's own session request stays the fallback.
 */
export async function getSessionUserSeed(): Promise<BetterAuthSessionUser | null> {
  try {
    const user = (await getRequestSession())?.user;
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      name: user.name,
      image: user.image ?? null,
    };
  } catch {
    return null;
  }
}

export const getCachedCurrentUser = cache(
  async (options?: { session?: SessionRead }): Promise<JovieUser | null> => {
    const bypassSession = await getCachedDevTestAuthSession();
    if (bypassSession) {
      const bypassUser = buildDevTestAuthCurrentUser(bypassSession);
      // The bypass persona preserves the Clerk-shaped currentUser contract
      // (emailAddresses / imageUrl / fullName / firstName / lastName /
      // username) so identity consumers (e.g. resolveUserIdentity) keep
      // working in dev/E2E without churn. JovieUser.id is the BA user id
      // for the real-auth path; for the bypass it falls back to the
      // persona's stable string so consumers that key on `user.id` still
      // get a stable identifier.
      const emailAddress = bypassUser.primaryEmailAddress.emailAddress;
      const emailEntry = {
        id: `bypass_email_${bypassUser.id}`,
        emailAddress,
      };
      const currentUser: JovieUser = {
        id: bypassUser.id,
        emailAddresses: [emailEntry],
        primaryEmailAddress: emailEntry,
        imageUrl: bypassUser.imageUrl,
        fullName: bypassUser.fullName,
        firstName: bypassUser.firstName ?? null,
        lastName: bypassUser.lastName ?? null,
        username: bypassUser.username ?? null,
      };
      const state = await getImpersonationState(bypassSession.dbUserId);
      if (!state) return currentUser;

      const target = await getAppUserById(state.effectiveUserId);
      return isUsableImpersonationTarget(target)
        ? toJovieUser({
            id: target.betterAuthUserId,
            email: target.email,
            name: target.name ?? target.email,
          })
        : currentUser;
    }

    try {
      const session = await loadBetterAuthSession(
        options?.session === 'fresh' ? 'fresh' : 'cookie'
      );
      if (!session) {
        await getImpersonationState(null);
        return null;
      }
      const appUser = await getAppUserByBetterAuthId(session.user.id);
      if (
        !appUser ||
        checkUserStatus(appUser.userStatus, appUser.deletedAt).isBlocked
      ) {
        await getImpersonationState(null);
        return null;
      }

      const currentUser = toJovieUser({
        id: session.user.id,
        email: session.user.email,
        emailVerified: session.user.emailVerified,
        name: session.user.name,
        image: session.user.image,
        username:
          (session.user as { username?: string | null }).username ?? null,
      });
      const state = await getImpersonationState(appUser.id);
      if (!state) return currentUser;

      const target = await getAppUserById(state.effectiveUserId);
      return isUsableImpersonationTarget(target)
        ? toJovieUser({
            id: target.betterAuthUserId,
            email: target.email,
            name: target.name ?? target.email,
          })
        : currentUser;
    } catch (error) {
      if (isMissingAuthRequestContext(error)) {
        return null;
      }
      throw error;
    }
  }
);
