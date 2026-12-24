'use client';

import {
  createContext,
  type ReactNode,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import { clearLegacyClerkSessionMarker } from '@/lib/auth/auth-session-cookies';
import { authClient } from '@/lib/auth/client';
import {
  type BetterAuthSessionUser,
  type JovieUser,
  toJovieUser,
} from '@/lib/auth/jovie-user';
import {
  isDesktopShellDocument,
  resolveDesktopSignOutRedirect,
} from '@/lib/desktop/desktop-sign-out';
import { applyCacheScope } from '@/lib/queries/cache-isolation';

// ============================================================================
// Jovie auth context fan-out (Better Auth port of hooks/useClerkSafe.tsx)
// ============================================================================
// INERT until the client-flip commit of the Better Auth migration
// (docs/auth/better-auth-migration-plan.md, build-order commit ⑦). At flip
// time `useClerkSafe.tsx` becomes a re-export shim over this module.
//
// ARCHITECTURE (unchanged from useClerkSafe): exactly ONE subscription to the
// auth source lives in the values provider; every consumer reads a derived
// slice through context. Components that can render with or without a live
// auth provider keep working — outside any provider the hooks return
// signed-out safe defaults.
//
// BOOTSTRAP DECISION: useClerkSafe had a third provider
// (ClerkSafeBootstrapProvider) that synthesized a fake Clerk user from
// `/api/dev/test-auth` bootstrap data, because the dev bypass minted
// app-side cookies Clerk's client SDK could not see. Under Better Auth the
// bypass mints REAL `ba_sessions` rows + session cookies, so a settled
// `authClient.useSession()` observes them. The server-resolved bootstrap
// user is still the initial user: the account menu must not stay a
// button-less skeleton for the whole time that round-trip is pending or
// when the client session fetch never settles. A live session user always
// replaces that initial user.
// ============================================================================

interface JovieSignOutOptions {
  /** Hard-navigation target after sign-out. Defaults to `/signin`. */
  readonly redirectUrl?: string;
}

/**
 * The slice of the Better Auth session consumers actually read.
 * Evidence: `activeSession?.id` (AccountSettingsSection.tsx →
 * SessionManagementCard current-session highlight) is the only field any
 * `useSessionSafe()` consumer touches.
 */
export interface JovieSession {
  readonly id: string;
  readonly userId: string;
}

export interface UseUserSafeReturn {
  readonly isLoaded: boolean;
  readonly isSignedIn: boolean;
  readonly user: JovieUser | null;
}

export interface UseAuthSafeReturn {
  readonly isLoaded: boolean;
  readonly isSignedIn: boolean;
  readonly userId: string | null;
  readonly sessionId: string | null;
  /** Trusted server seed only, until the first live session result settles. */
  readonly bootstrapSessionPending?: boolean;
  readonly getToken: () => Promise<string | null>;
  readonly signOut: (options?: JovieSignOutOptions) => Promise<void>;
}

export interface UseSessionSafeReturn {
  readonly isLoaded: boolean;
  readonly isSignedIn: boolean;
  readonly session: JovieSession | null;
}

/**
 * Sign out of the live Better Auth session, then hard-navigate.
 *
 * Hard navigation (location.assign, not router.push) intentionally drops all
 * client state after the session ends. Revocation failures are swallowed:
 * we navigate regardless, and if the session cookie survived a failed
 * revocation the destination's auth gate bounces the still-signed-in user
 * back, so the failure is visible rather than silent.
 */
export async function signOut(options?: JovieSignOutOptions): Promise<void> {
  applyCacheScope({
    userId: null,
    sessionId: null,
    profileId: null,
    impersonationSubject: null,
    ready: true,
  });
  await authClient.signOut().catch(() => undefined);
  clearLegacyClerkSessionMarker();

  const redirectUrl = resolveDesktopSignOutRedirect(
    options?.redirectUrl ?? '/signin',
    isDesktopShellDocument()
  );
  if (typeof globalThis.location?.assign === 'function') {
    globalThis.location.assign(redirectUrl);
  }
}

/**
 * Cookie-backed Better Auth sessions ride same-origin fetches automatically,
 * and a grep of `getToken` shows ZERO client-side consumers (the only web
 * hits are a local helper named `getTokenIfModified` in
 * SettingsAdPixelsSection.tsx and server/native/e2e code), so no client
 * token is ever needed. Kept in the signature for Clerk `useAuth()`
 * compatibility; always resolves `null`. A future consumer that genuinely
 * needs a token (e.g. non-cookie transport) must use the server-side bearer
 * plugin path instead of this hook.
 */
const getToken = async (): Promise<string | null> => null;

const noopSignOut = async (_options?: JovieSignOutOptions): Promise<void> => {
  // Mock/DB-less mode has no server session to revoke.
};

const DEFAULT_USER_RETURN: UseUserSafeReturn = {
  isLoaded: true,
  isSignedIn: false,
  user: null,
};

const DEFAULT_AUTH_RETURN: UseAuthSafeReturn = {
  isLoaded: true,
  isSignedIn: false,
  userId: null,
  sessionId: null,
  getToken,
  signOut: noopSignOut,
};

const DEFAULT_SESSION_RETURN: UseSessionSafeReturn = {
  isLoaded: true,
  isSignedIn: false,
  session: null,
};

interface JovieAuthContextValue {
  readonly user: UseUserSafeReturn;
  readonly auth: UseAuthSafeReturn;
  readonly session: UseSessionSafeReturn;
  readonly canRenderAuthUi: boolean;
}

const JovieAuthContext = createContext<JovieAuthContextValue | null>(null);

/**
 * True only for the first session result that confirms the user the server
 * already rendered this page for. Signed-out and different-account results are
 * never a confirmation.
 */
function confirmsServerUser(
  shown: JovieAuthContextValue,
  live: JovieAuthContextValue,
  serverUserId: string | null
): boolean {
  return (
    serverUserId !== null &&
    (!shown.auth.isLoaded || shown.auth.bootstrapSessionPending === true) &&
    live.auth.sessionId !== null &&
    live.auth.userId === serverUserId
  );
}

/**
 * Live provider: subscribes to the Better Auth session ONCE and fans the
 * derived user/auth/session slices out via context. Mounts wherever
 * ClerkProvider + ClerkSafeValuesProvider mount today (client-flip commit).
 */
export function JovieAuthValuesProvider({
  children,
  initialUser = null,
  serverUserId,
}: {
  readonly children: ReactNode;
  /**
   * Server-resolved user for the dev-test bypass. Shown until
   * `useSession()` returns its own user, so the account control is not a
   * skeleton with no button while that request is pending.
   */
  readonly initialUser?: BetterAuthSessionUser | null;
  /** Streamed id of the user the server rendered this page for. */
  readonly serverUserId?: Promise<string | null>;
}) {
  const { data, isPending } = authClient.useSession();
  const [sessionSettled, setSessionSettled] = useState(
    () => !isPending || Boolean(data?.session)
  );
  useIsomorphicLayoutEffect(() => {
    if (!isPending || data?.session) setSessionSettled(true);
  }, [isPending, data?.session]);
  const bootstrapSessionPending = Boolean(
    initialUser && isPending && !sessionSettled && !data?.user
  );
  const [streamedUserId, setStreamedUserId] = useState<string | null>(null);
  useEffect(() => {
    // Once the session has settled its value is out; a late id must not hold
    // back what consumers already read.
    if (!isPending) return;
    let current = true;
    serverUserId?.then(
      id => {
        if (current) setStreamedUserId(id);
      },
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [serverUserId, isPending]);

  const live = useMemo<JovieAuthContextValue>(() => {
    // Clerk's isLoaded meant "Clerk JS finished booting"; the Better Auth
    // equivalent is "the initial session fetch settled". Refetches keep
    // isLoaded true (isRefetching is deliberately ignored) so consumers
    // never flash loading states on revalidation. A server-resolved
    // initial user counts as loaded immediately.
    const sessionUser = data?.user ? toJovieUser(data.user) : null;
    const seededUser = initialUser ? toJovieUser(initialUser) : null;
    const user = sessionUser ?? seededUser;
    const isLoaded = !isPending || user !== null;
    const isSignedIn = user !== null;

    return {
      user: { isLoaded, isSignedIn, user },
      auth: {
        isLoaded,
        isSignedIn,
        userId: user?.id ?? null,
        sessionId: data?.session?.id ?? null,
        bootstrapSessionPending,
        getToken,
        signOut,
      },
      session: {
        isLoaded,
        isSignedIn,
        session: data?.session
          ? { id: data.session.id, userId: data.session.userId }
          : null,
      },
      canRenderAuthUi: true,
    };
  }, [data, initialUser, isPending, bootstrapSessionPending]);

  // An urgent context change above a Suspense boundary that has not hydrated
  // makes React replace the server-rendered page with its fallback. When the
  // session only confirms that page's user, publish it as a deferred update so
  // React hydrates the page first. Every other change is published at once.
  const deferred = useDeferredValue(live);
  const value = confirmsServerUser(
    deferred,
    live,
    streamedUserId ?? initialUser?.id ?? null
  )
    ? deferred
    : live;

  return (
    <JovieAuthContext.Provider value={value}>
      {children}
    </JovieAuthContext.Provider>
  );
}

/**
 * Server-verified user for the signed-in shell. The shell layout has already
 * read the session to authorize the request, so account chrome must not wait
 * for the browser to ask `/api/auth/get-session` the same question again.
 *
 * Only the `user` slice is seeded, and only until the live session settles:
 * a live user, a signed-out result and a different account all win. `auth` and
 * `session` stay live because the query-cache fence and session management
 * need the real session id.
 */
export function JovieAuthUserSeed({
  children,
  user,
}: {
  readonly children: ReactNode;
  readonly user: BetterAuthSessionUser | null;
}) {
  const context = useContext(JovieAuthContext);
  const value = useMemo<JovieAuthContextValue | null>(() => {
    if (!context || context.user.isLoaded || !user) return context;
    return {
      ...context,
      user: { isLoaded: true, isSignedIn: true, user: toJovieUser(user) },
    };
  }, [context, user]);

  return (
    <JovieAuthContext.Provider value={value}>
      {children}
    </JovieAuthContext.Provider>
  );
}

/**
 * Safe-defaults provider for mock/DB-less mode: build-time rendering, tests,
 * and bypassed-auth origins (keyed off NEXT_PUBLIC_AUTH_MOCK). Everything renders
 * signed-out and auth UI stays hidden.
 */
export function JovieAuthDefaultsProvider({
  children,
  fixtureUser = null,
}: {
  readonly children: ReactNode;
  /** Local demo identity only. Never creates a session or enables auth UI. */
  readonly fixtureUser?: JovieUser | null;
}) {
  return (
    <JovieAuthContext.Provider
      value={{
        user: fixtureUser
          ? { isLoaded: true, isSignedIn: false, user: fixtureUser }
          : DEFAULT_USER_RETURN,
        auth: DEFAULT_AUTH_RETURN,
        session: DEFAULT_SESSION_RETURN,
        canRenderAuthUi: false,
      }}
    >
      {children}
    </JovieAuthContext.Provider>
  );
}

/**
 * Signature-compatible replacement for useClerkSafe's `useUserSafe()`.
 * Returns signed-out defaults outside any provider.
 */
export function useUserSafe(): UseUserSafeReturn {
  const context = useContext(JovieAuthContext);
  if (!context) {
    return DEFAULT_USER_RETURN;
  }
  return context.user;
}

/**
 * Signature-compatible replacement for useClerkSafe's `useAuthSafe()`.
 * Returns signed-out defaults outside any provider.
 */
export function useAuthSafe(): UseAuthSafeReturn {
  const context = useContext(JovieAuthContext);
  if (!context) {
    return DEFAULT_AUTH_RETURN;
  }
  return context.auth;
}

/**
 * Signature-compatible replacement for useClerkSafe's `useSessionSafe()`.
 * Returns signed-out defaults outside any provider.
 */
export function useSessionSafe(): UseSessionSafeReturn {
  const context = useContext(JovieAuthContext);
  if (!context) {
    return DEFAULT_SESSION_RETURN;
  }
  return context.session;
}

/**
 * Whether live auth UI (sign-in forms, One Tap, user button menus that hit
 * the network) may render. Mirrors useClerkSafe's `useCanRenderClerkUi`.
 */
export function useCanRenderAuthUi(): boolean {
  const context = useContext(JovieAuthContext);
  return context?.canRenderAuthUi ?? false;
}

// Jovie-named aliases (migration plan hooks decision): identical bindings,
// so `useJovieAuth === useAuthSafe` etc. New code should prefer these names.
export const useJovieAuth = useAuthSafe;
export const useJovieUser = useUserSafe;
export const useJovieSession = useSessionSafe;

export type { JovieUser } from '@/lib/auth/jovie-user';
export type { JovieSignOutOptions };
