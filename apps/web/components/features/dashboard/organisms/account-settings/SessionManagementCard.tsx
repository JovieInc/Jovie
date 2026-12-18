'use client';

/**
 * SessionManagementCard Component
 *
 * Lists the signed-in user's active Better Auth sessions and lets them end
 * an individual session, or every other session at once ("sign out
 * everywhere" — JOV-6592).
 */

import { Badge, Button, ConfirmDialog } from '@jovie/ui';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { LoadingSkeleton } from '@/components/molecules/LoadingSkeleton';
import { APP_ROUTES } from '@/constants/routes';
import { signOut } from '@/hooks/useJovieAuth';
import { authClient } from '@/lib/auth/client';
import { beginDesktopWorkOperation } from '@/lib/desktop/session-work-state';
import { captureError } from '@/lib/error-tracking';
import { useNotifications } from '@/lib/hooks/useNotifications';
import { cn } from '@/lib/utils';

import type { BetterAuthSessionResource } from './types';
import {
  extractErrorMessage,
  formatRelativeDate,
  formatSessionDeviceName,
} from './utils';

export interface SessionManagementCardProps {
  readonly activeSessionId: string | null | undefined;
  /** When false, session list fetches wait until the client auth session is ready. */
  readonly sessionsEnabled?: boolean;
}

/** Rows shown before "Show all"; the loading frame reserves exactly this. */
export const SESSION_PREVIEW_ROWS = 3;
const SESSION_SKELETON_KEYS = Array.from(
  { length: SESSION_PREVIEW_ROWS },
  (_, index) => `session-skeleton-${index}`
);
const SESSION_ROW_CLASS =
  'flex h-16 items-center justify-between gap-3 px-4 sm:px-5';

/**
 * Fixed geometry for every state (loading, error, empty, loaded) so the list
 * arriving ~seconds after paint never pushes the settings page (was CLS 0.22
 * desktop / 0.37 mobile).
 */
function SessionsFrame({
  actions,
  children,
  reserveListHeight = true,
}: {
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly reserveListHeight?: boolean;
}) {
  return (
    <div data-testid='session-management-frame'>
      {actions ? (
        <div className='flex h-8 items-center justify-between gap-2 px-4 sm:px-5'>
          {actions}
        </div>
      ) : null}
      <div
        className={cn(
          'divide-y divide-subtle/60 overflow-hidden',
          reserveListHeight && 'min-h-48'
        )}
      >
        {children}
      </div>
    </div>
  );
}

function orderSessions(
  sessions: readonly BetterAuthSessionResource[],
  activeSessionId: string | null | undefined
): BetterAuthSessionResource[] {
  return [...sessions].sort((a, b) => {
    if (a.id === activeSessionId) return -1;
    if (b.id === activeSessionId) return 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

/** The card's loading geometry, also shown before auth has loaded. */
export function SessionManagementSkeleton() {
  return (
    <SessionsFrame>
      {SESSION_SKELETON_KEYS.map(key => (
        <div
          key={key}
          className={SESSION_ROW_CLASS}
          data-testid='session-row-skeleton'
        >
          <LoadingSkeleton height='h-10' />
        </div>
      ))}
    </SessionsFrame>
  );
}

export function SessionManagementCard({
  activeSessionId,
  sessionsEnabled = true,
}: SessionManagementCardProps) {
  const notifications = useNotifications();
  const [sessions, setSessions] = useState<BetterAuthSessionResource[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [requiresSignIn, setRequiresSignIn] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [endingSessionId, setEndingSessionId] = useState<string | null>(null);
  const [endingAllOthers, setEndingAllOthers] = useState(false);
  const [sessionToEnd, setSessionToEnd] =
    useState<BetterAuthSessionResource | null>(null);
  const [confirmEndAllOthers, setConfirmEndAllOthers] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!sessionsEnabled) {
      return undefined;
    }

    let cancelled = false;

    async function loadSessions() {
      setSessionsLoading(true);
      setSessionsError(null);
      setRequiresSignIn(false);

      try {
        const { data, error } = await authClient.listSessions();
        if (error) throw error;
        if (!Array.isArray(data))
          throw new Error('Invalid session list response');
        if (!cancelled) {
          setSessions(data);
        }
      } catch (error) {
        if (!cancelled) {
          const code =
            error && typeof error === 'object' && 'code' in error
              ? error.code
              : null;
          // A stale privileged session must re-authenticate. A generic
          // UNAUTHORIZED while the shell is already signed in is a failed
          // read, not a reason to sign the person out.
          const needsSignIn = code === 'SESSION_NOT_FRESH';
          setRequiresSignIn(needsSignIn);
          setSessionsError(
            needsSignIn
              ? 'Sign out of this device, then sign in again to manage active sessions.'
              : 'Unable to load active sessions right now.'
          );
          void captureError('Failed to load sessions', error, {
            source: 'SessionManagementCard',
          });
        }
      } finally {
        if (!cancelled) {
          setSessionsLoading(false);
        }
      }
    }

    void loadSessions();

    return () => {
      cancelled = true;
    };
  }, [retryCount, sessionsEnabled]);

  const handleEndSession = async (session: BetterAuthSessionResource) => {
    const finishWork = beginDesktopWorkOperation('pending-action');
    setEndingSessionId(session.id);
    try {
      const { error } = await authClient.revokeSession({
        token: session.token,
      });
      if (error) throw error;
      setSessions(prev => prev.filter(item => item.id !== session.id));
      notifications.success('Session ended');
    } catch (error) {
      const message = extractErrorMessage(error);
      notifications.error(message);
    } finally {
      finishWork();
      setEndingSessionId(null);
    }
  };

  const handleEndAllOtherSessions = async () => {
    const finishWork = beginDesktopWorkOperation('pending-action');
    setEndingAllOthers(true);
    try {
      const { error } = await authClient.revokeOtherSessions();
      if (error) throw error;
      setSessions(prev => prev.filter(item => item.id === activeSessionId));
      notifications.success('Signed out of all other sessions');
    } catch (error) {
      const message = extractErrorMessage(error);
      notifications.error(message);
    } finally {
      finishWork();
      setEndingAllOthers(false);
    }
  };

  const otherSessionCount = sessions.filter(
    session => session.id !== activeSessionId
  ).length;
  const orderedSessions = useMemo(
    () => orderSessions(sessions, activeSessionId),
    [sessions, activeSessionId]
  );
  const visibleSessions = showAll
    ? orderedSessions
    : orderedSessions.slice(0, SESSION_PREVIEW_ROWS);
  const hiddenCount = orderedSessions.length - SESSION_PREVIEW_ROWS;

  if (!sessionsEnabled || sessionsLoading) return <SessionManagementSkeleton />;

  if (sessionsError) {
    return (
      <SessionsFrame reserveListHeight={false}>
        <div
          role='alert'
          className='flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5'
        >
          <p className='text-app text-secondary-token'>{sessionsError}</p>
          {requiresSignIn ? (
            <Button
              variant='secondary'
              size='sm'
              disabled={signingIn}
              onClick={async () => {
                const finishWork = beginDesktopWorkOperation('authentication');
                setSigningIn(true);
                try {
                  await signOut({
                    redirectUrl: `${APP_ROUTES.SIGNIN}?redirect_url=${encodeURIComponent(APP_ROUTES.SETTINGS_ACCOUNT)}`,
                  });
                } finally {
                  finishWork();
                  setSigningIn(false);
                }
              }}
            >
              Sign In Again
            </Button>
          ) : (
            <Button
              variant='secondary'
              size='sm'
              onClick={() => setRetryCount(count => count + 1)}
            >
              Retry
            </Button>
          )}
        </div>
      </SessionsFrame>
    );
  }

  if (sessions.length === 0) {
    return (
      <SessionsFrame reserveListHeight={false}>
        <div className={cn(SESSION_ROW_CLASS, 'min-h-0 h-auto py-4')}>
          <p className='text-app text-secondary-token'>No active sessions.</p>
        </div>
      </SessionsFrame>
    );
  }

  return (
    <>
      <SessionsFrame
        actions={
          <>
            {hiddenCount > 0 ? (
              <Button
                variant='ghost'
                size='sm'
                onClick={() => setShowAll(current => !current)}
                aria-expanded={showAll}
                // Optical seam: label text aligns with the row text below.
                className='-ml-3'
                data-testid='session-show-all'
              >
                {showAll
                  ? 'Show Recent Sessions'
                  : `Show All ${orderedSessions.length} Sessions`}
              </Button>
            ) : (
              <span />
            )}
            {otherSessionCount > 0 ? (
              <Button
                variant='ghost'
                size='sm'
                destructive
                disabled={endingAllOthers}
                onClick={() => setConfirmEndAllOthers(true)}
                className='-mr-3'
              >
                {endingAllOthers ? 'Signing out…' : 'Sign out other sessions'}
              </Button>
            ) : null}
          </>
        }
      >
        {visibleSessions.map(session => {
          const isCurrent = session.id === activeSessionId;

          return (
            <div
              key={session.id}
              className={SESSION_ROW_CLASS}
              data-testid='session-row'
            >
              <div className='min-w-0'>
                <div className='flex flex-wrap items-center gap-1.5'>
                  <p className='text-app font-caption text-primary-token'>
                    {isCurrent
                      ? 'This device'
                      : formatSessionDeviceName(session.userAgent)}
                  </p>
                  {isCurrent ? (
                    <Badge variant='secondary' size='sm'>
                      Current Session
                    </Badge>
                  ) : null}
                </div>
                <p className='mt-0.5 text-2xs text-secondary-token'>
                  Last active {formatRelativeDate(session.updatedAt)}
                </p>
              </div>

              {isCurrent ? null : (
                <Button
                  variant='ghost'
                  size='sm'
                  disabled={endingSessionId === session.id}
                  onClick={() => setSessionToEnd(session)}
                  className='shrink-0'
                >
                  {endingSessionId === session.id ? 'Ending…' : 'End session'}
                </Button>
              )}
            </div>
          );
        })}
      </SessionsFrame>

      <ConfirmDialog
        open={Boolean(sessionToEnd)}
        onOpenChange={open => {
          if (!open) setSessionToEnd(null);
        }}
        title='End session?'
        description="This will sign out the device. If you don't recognise this session, consider changing your password too."
        confirmLabel='End session'
        variant='destructive'
        onConfirm={async () => {
          if (sessionToEnd) await handleEndSession(sessionToEnd);
        }}
      />

      <ConfirmDialog
        open={confirmEndAllOthers}
        onOpenChange={setConfirmEndAllOthers}
        title='Sign out other sessions?'
        description='This signs out every device except this one. Anyone else signed in on your account will need to sign in again.'
        confirmLabel='Sign out other sessions'
        variant='destructive'
        onConfirm={handleEndAllOtherSessions}
      />
    </>
  );
}
