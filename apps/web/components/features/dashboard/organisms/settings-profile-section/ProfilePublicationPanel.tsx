'use client';

import { Button, ConfirmDialog } from '@jovie/ui';
import { ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { SettingsPanel } from '@/components/molecules/settings/SettingsPanel';
import { useClipboard } from '@/hooks/useClipboard';
import { FetchError, fetchWithTimeout } from '@/lib/queries/fetch';
import { useProfileSaveMutation } from '@/lib/queries/useProfileMutation';

type PublicationState =
  | 'private'
  | 'withdrawn'
  | 'publishing'
  | 'withdrawing'
  | 'checking'
  | 'checking-withdrawal'
  | 'unconfirmed'
  | 'withdrawal-unconfirmed'
  | 'rejected'
  | 'withdrawal-rejected'
  | 'public';

const STATUS_TEXT: Record<PublicationState, string> = {
  private: 'Private. Visitors can’t open your profile.',
  withdrawn: 'Profile withdrawn. Visitors can’t open your profile.',
  publishing: 'Publishing your profile…',
  withdrawing: 'Withdrawing your profile…',
  checking: 'Checking whether visitors can open your profile…',
  'checking-withdrawal': 'Checking whether your profile is private…',
  unconfirmed: 'We couldn’t confirm your profile is public.',
  'withdrawal-unconfirmed': 'We couldn’t confirm your profile is private.',
  rejected: 'We couldn’t publish your profile. Try again.',
  'withdrawal-rejected': 'We couldn’t withdraw your profile. Try again.',
  public: 'Public. Visitors can open your profile link.',
};

interface ProfilePublicationPanelProps {
  readonly profileId: string;
  readonly username: string;
  readonly isPublic: boolean;
  readonly onVisibilityConfirmed?: () => void;
}

async function readPublication(username: string, signal: AbortSignal) {
  const result = await fetchWithTimeout<{ published?: unknown }>(
    `/api/profile-publication?username=${encodeURIComponent(username)}`,
    { cache: 'no-store', credentials: 'omit', signal }
  );
  return result?.published;
}

export function ProfilePublicationPanel({
  profileId,
  username,
  isPublic,
  onVisibilityConfirmed,
}: ProfilePublicationPanelProps) {
  const { mutateAsync } = useProfileSaveMutation(profileId);
  const [state, setState] = useState<PublicationState>(
    isPublic ? 'checking' : 'private'
  );
  const requestRef = useRef<AbortController | null>(null);
  const verifiedWrite = useRef(false);
  const actionRef = useRef<HTMLButtonElement>(null);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const handoffFocus = useRef(false);
  const [confirmWithdrawal, setConfirmWithdrawal] = useState(false);
  const clipboard = useClipboard();
  const href = `/${encodeURIComponent(username)}`;

  useEffect(() => {
    const request = new AbortController();
    if (isPublic && !verifiedWrite.current && !requestRef.current) {
      void readPublication(username, request.signal)
        .then(published => {
          if (!request.signal.aborted)
            setState(published === true ? 'public' : 'unconfirmed');
        })
        .catch(() => {
          if (!request.signal.aborted) setState('unconfirmed');
        });
    }
    return () => request.abort();
  }, [isPublic, username]);

  useEffect(() => () => requestRef.current?.abort(), []);

  useEffect(() => {
    if (handoffFocus.current && (state === 'public' || state === 'withdrawn')) {
      handoffFocus.current = false;
      (state === 'public' ? linkRef : actionRef).current?.focus();
    }
  }, [state]);

  const showShare = state === 'public' || state === 'withdrawal-rejected';
  const checking = state === 'checking' || state === 'checking-withdrawal';
  const busy = state === 'publishing' || state === 'withdrawing' || checking;
  const actionLabel = showShare
    ? 'Withdraw Profile'
    : state === 'publishing'
      ? 'Publishing…'
      : state === 'withdrawing'
        ? 'Withdrawing…'
        : checking
          ? 'Checking…'
          : state === 'unconfirmed'
            ? 'Check Publication'
            : state === 'withdrawal-unconfirmed'
              ? 'Check Withdrawal'
              : 'Publish Profile';

  async function updateVisibility(targetPublic: boolean, write: boolean) {
    if (busy || requestRef.current) return;
    const request = new AbortController();
    requestRef.current = request;
    let awaitingWrite = write;
    const unconfirmed = targetPublic ? 'unconfirmed' : 'withdrawal-unconfirmed';
    try {
      if (write) {
        setState(targetPublic ? 'publishing' : 'withdrawing');
        const { profile } = await mutateAsync({
          profileId,
          updates: { isPublic: targetPublic },
        });
        awaitingWrite = false;
        if (request.signal.aborted) return;
        if (
          profile.id !== profileId ||
          profile.username?.toLowerCase() !== username.toLowerCase() ||
          profile.isPublic !== targetPublic
        ) {
          setState(unconfirmed);
          return;
        }
      }
      setState(targetPublic ? 'checking' : 'checking-withdrawal');
      const published = await readPublication(username, request.signal);
      if (request.signal.aborted) return;
      if (published === targetPublic) {
        verifiedWrite.current = true;
        handoffFocus.current = document.activeElement === actionRef.current;
        setState(targetPublic ? 'public' : 'withdrawn');
        onVisibilityConfirmed?.();
      } else {
        setState(unconfirmed);
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setState(
          awaitingWrite && error instanceof FetchError && error.isClientError()
            ? targetPublic
              ? 'rejected'
              : 'withdrawal-rejected'
            : unconfirmed
        );
      }
    } finally {
      requestRef.current = null;
    }
  }

  function activate() {
    if (busy || requestRef.current) return;
    if (showShare) {
      setConfirmWithdrawal(true);
    } else {
      void updateVisibility(
        state !== 'withdrawal-unconfirmed',
        state !== 'unconfirmed' && state !== 'withdrawal-unconfirmed'
      );
    }
  }

  return (
    <SettingsPanel
      title='Profile Visibility'
      bodyClassName='flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between'
    >
      <p role='status' className='text-app text-secondary-token'>
        {STATUS_TEXT[state]}
      </p>
      <div className='flex flex-wrap items-center gap-2'>
        {showShare ? (
          <>
            <Button asChild variant='secondary' size='lg'>
              <a
                ref={linkRef}
                href={href}
                target='_blank'
                rel='noopener noreferrer'
              >
                Open Public Profile
                <ExternalLink aria-hidden='true' />
              </a>
            </Button>
            <Button
              type='button'
              variant='secondary'
              size='lg'
              onClick={() =>
                void clipboard.copy(new URL(href, window.location.origin).href)
              }
              aria-disabled={clipboard.isCopying}
              aria-label='Copy Profile Link'
            >
              {clipboard.isSuccess
                ? 'Link Copied'
                : clipboard.isError
                  ? 'Retry Copy'
                  : 'Copy Profile Link'}
            </Button>
            <div className='sr-only' aria-live='polite'>
              {clipboard.isSuccess
                ? 'Profile link copied.'
                : clipboard.isError
                  ? 'Couldn’t copy the profile link.'
                  : ''}
            </div>
          </>
        ) : null}
        <Button
          ref={actionRef}
          type='button'
          size='lg'
          variant={showShare ? 'ghost' : 'primary'}
          aria-disabled={busy}
          onClick={activate}
          data-testid={
            showShare ||
            state === 'withdrawing' ||
            state === 'checking-withdrawal' ||
            state === 'withdrawal-unconfirmed'
              ? 'profile-withdraw-action'
              : 'profile-publish-action'
          }
        >
          {actionLabel}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmWithdrawal}
        onOpenChange={setConfirmWithdrawal}
        title='Withdraw your profile?'
        body='Visitors won’t be able to open your profile link. This won’t delete your profile or edits.'
        confirmLabel='Withdraw Profile'
        variant='destructive'
        onCloseAutoFocus={event => {
          event.preventDefault();
          actionRef.current?.focus();
        }}
        onConfirm={() => {
          void updateVisibility(false, true);
        }}
      />
    </SettingsPanel>
  );
}
