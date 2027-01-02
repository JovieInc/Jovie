'use client';

/**
 * ProfileEditPreviewCard Component
 *
 * Displays a preview of a proposed profile edit from the chat.
 * The artist can edit, copy, save or discard it. The card names the profile
 * and who can see it, because saving and verifying are separate steps.
 */

import { HostDrawnTextarea } from '@jovie/ui';
import { CompositeField } from '@jovie/ui/atoms/composite-field';
import { Check, ExternalLink, Loader2, X } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import { useOptionalDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { toast } from '@/components/feedback';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { DrawerButton } from '@/components/molecules/drawer';
import { useClipboard } from '@/hooks/useClipboard';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import {
  type ProfileVisibility,
  profileVisibility,
} from '@/lib/profile/profile-visibility';
import {
  capitalize,
  type ProfileEditPreview,
  useProfileEditDraft,
} from './useProfileEditDraft';

export type { ProfileEditPreview } from './useProfileEditDraft';

function getSourceHost(sourceUrl: string | undefined): string | null {
  if (!sourceUrl) return null;
  try {
    return new URL(sourceUrl).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Pressing Edit moves the caret into the draft it opened. */
function focusOnOpen(field: HTMLTextAreaElement | null) {
  field?.focus({ preventScroll: true });
}

interface ProfileEditPreviewCardProps {
  readonly preview: ProfileEditPreview;
  readonly onApply?: () => void;
  readonly onCancel?: () => void;
  readonly profileId: string;
  /** Stable proposal id, so a reopened chat keeps what the artist decided. */
  readonly toolCallId?: string;
}

function formatValue(value: string | string[] | null): string {
  if (value === null || value === undefined) {
    return 'Not set';
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? value.join(', ') : 'None';
  }
  return value || 'Not set';
}

/** What the artist decided, in one line. Saving never verifies a profile. */
function DecisionReceipt({
  title,
  detail,
  icon: Icon,
  onUndo,
  undoing = false,
}: {
  readonly title: string;
  readonly detail?: ReactNode;
  readonly icon: typeof Check;
  readonly onUndo?: () => void;
  readonly undoing?: boolean;
}) {
  return (
    <ContentSurfaceCard>
      <div
        className='flex items-center justify-between gap-2 p-3'
        role='status'
        data-testid='profile-edit-receipt'
      >
        <div className='min-w-0 space-y-0.5'>
          <p className='text-app font-semibold tracking-tight text-primary-token'>
            {title}
          </p>
          {detail ? (
            <p className='text-xs text-secondary-token'>{detail}</p>
          ) : null}
        </div>
        <div className='flex shrink-0 items-center gap-1.5'>
          {onUndo ? (
            <DrawerButton
              type='button'
              tone='ghost'
              onClick={onUndo}
              disabled={undoing}
            >
              Undo
            </DrawerButton>
          ) : null}
          <Icon
            aria-hidden='true'
            className='h-3.5 w-3.5 text-secondary-token'
          />
        </div>
      </div>
    </ContentSurfaceCard>
  );
}

/** Who sees the draft once it is saved, said before the button is pressed. */
const VISIBILITY_BEFORE_SAVE: Record<ProfileVisibility, string> = {
  public: 'Your page is public. Visitors see this as soon as you update it.',
  pending: 'Not public yet. Visitors will see this once we confirm it’s you.',
  private: 'Visitors can’t see your page. Saving won’t change that.',
};

const VISIBILITY_AFTER_SAVE: Record<ProfileVisibility, ReactNode> = {
  public: 'Visitors can see it now.',
  pending: (
    <>
      Visitors will see it once{' '}
      <Link
        href={CLAIM_STATUS_HREF}
        className='underline decoration-dotted underline-offset-2 hover:text-primary-token'
      >
        we confirm it’s you
      </Link>
      .
    </>
  ),
  private: 'Visitors still can’t see your page.',
};

export function ProfileEditPreviewCard({
  preview,
  onApply,
  onCancel,
  profileId,
  toolCallId,
}: ProfileEditPreviewCardProps) {
  const draft = useProfileEditDraft({
    preview,
    profileId,
    toolCallId,
    onApply,
    onCancel,
  });
  const { noun, edited, shownValue, currentValue } = draft;
  const [editing, setEditing] = useState<string | null>(null);
  const reopened = useRef(false);
  const closeEditor = (next: string | null) => {
    reopened.current = true;
    setEditing(null);
    draft.setEdited(next);
  };
  /** Closing the editor hands focus back to Edit, not to the page. */
  const restoreFocus = useCallback((button: HTMLButtonElement | null) => {
    if (button && reopened.current) button.focus({ preventScroll: true });
    if (button) reopened.current = false;
  }, []);
  const { copy, isSuccess: copied } = useClipboard({
    onError: () =>
      toast.error('Couldn’t copy. Press and hold the text to select it.'),
  });
  const dashboardProfile = useOptionalDashboardData()?.selectedProfile;
  const profile =
    dashboardProfile?.id === profileId ? dashboardProfile : undefined;
  const visibility = profile ? profileVisibility(profile) : undefined;
  const shownText = typeof shownValue === 'string' ? shownValue : null;

  if (draft.applied) {
    let after = visibility;
    if (draft.savedPublic === true) after = 'public';
    else if (draft.savedPublic === false && visibility === 'public')
      after = 'private';
    else if (draft.savedPublic === false) after ??= 'private';
    return (
      <DecisionReceipt
        title={`${capitalize(noun)} Saved`}
        detail={after ? VISIBILITY_AFTER_SAVE[after] : undefined}
        icon={Check}
        onUndo={draft.undoSave}
        undoing={draft.isPending}
      />
    );
  }

  if (draft.cancelled) {
    // The confirmation of a finished choice. design: message
    return (
      <DecisionReceipt
        title='Draft Discarded'
        detail={`Your ${noun} didn’t change.`}
        icon={X}
        onUndo={draft.undoDiscard}
      />
    );
  }

  const sourceHost = getSourceHost(preview.sourceUrl);
  const handle = profile?.username ? `@${profile.username}` : null;
  const isEditing = editing !== null;
  const hasCurrent = Array.isArray(currentValue)
    ? currentValue.length > 0
    : Boolean(currentValue);
  const fieldName = capitalize(noun);
  const draftTitle = `${fieldName} Draft${handle ? ` for ${handle}` : ''}`;
  const saveLabel =
    visibility === 'public'
      ? `Update Public ${fieldName}`
      : `Save ${fieldName}`;

  return (
    <ContentSurfaceCard className='overflow-hidden'>
      <div className='px-3 py-2'>
        <div className='space-y-0.5'>
          <h4 className='text-app font-semibold tracking-tight text-primary-token'>
            {draftTitle}
          </h4>
          {visibility ? (
            <p
              className='text-2xs leading-[1.45] text-secondary-token'
              data-testid='profile-edit-visibility'
            >
              {VISIBILITY_BEFORE_SAVE[visibility]}
            </p>
          ) : null}
          {preview.reason && (
            <p className='text-2xs leading-[1.45] text-secondary-token'>
              {preview.reason}
            </p>
          )}
          {sourceHost ? (
            <p className='inline-flex items-center gap-1 text-2xs leading-[1.45] text-secondary-token'>
              <ExternalLink aria-hidden='true' className='h-3 w-3' />
              <span>
                Imported from{' '}
                <a
                  href={preview.sourceUrl}
                  target='_blank'
                  rel='noopener noreferrer'
                  className='underline decoration-dotted underline-offset-2 hover:text-primary-token'
                >
                  {sourceHost}
                </a>
              </span>
            </p>
          ) : null}
        </div>
      </div>

      <div className='space-y-2 px-3 py-2'>
        {draft.isStale ? (
          /* Changed on another device. design: not-saved */
          <p role='alert' className='text-pretty text-xs text-secondary-token'>
            Not saved. Your {noun} changed after this draft was written. Read
            the current one below. {saveLabel} replaces it, Discard keeps it.
          </p>
        ) : null}
        {hasCurrent ? (
          <div className='rounded-lg border border-subtle bg-surface-0 px-2.5 py-2'>
            <div className='mb-0.5 text-app font-caption tracking-normal text-secondary-token'>
              Current
            </div>
            <div className='whitespace-pre-wrap text-app tracking-tight text-primary-token'>
              {formatValue(currentValue)}
            </div>
          </div>
        ) : (
          <p className='text-xs text-secondary-token'>
            {preview.field === 'genres' ? 'No genres yet.' : `No ${noun} yet.`}
          </p>
        )}
        {isEditing ? (
          <div className='system-b-chat-profile-draft-field'>
            <CompositeField shape='md'>
              <HostDrawnTextarea
                ref={focusOnOpen}
                rows={preview.field === 'bio' ? 5 : 1}
                dir='auto'
                aria-label={`Edit ${noun} draft`}
                value={editing}
                onChange={event => {
                  const text = event.target.value;
                  setEditing(text);
                  draft.rememberTyping(text);
                }}
                onKeyDown={event => {
                  if (event.key !== 'Escape') return;
                  event.stopPropagation();
                  closeEditor(edited);
                }}
              />
            </CompositeField>
          </div>
        ) : (
          <div className='rounded-lg border border-accent/20 bg-accent/5 px-2.5 py-2'>
            <div className='mb-0.5 text-app font-caption tracking-normal text-(--linear-accent)'>
              {edited === null ? 'New' : 'Edited, Not Saved Yet'}
            </div>
            <div
              className='whitespace-pre-wrap text-app tracking-tight text-primary-token'
              data-testid='profile-edit-draft'
            >
              {formatValue(shownValue)}
            </div>
          </div>
        )}
        {preview.field === 'bio' ? (
          <p className='text-xs text-secondary-token'>
            Check every fact before you save.
          </p>
        ) : null}
      </div>

      <div className='flex flex-wrap items-center gap-1.5 border-t border-subtle px-3 py-2'>
        {isEditing ? (
          <>
            <DrawerButton
              type='button'
              tone='primary'
              disabled={!editing.trim()}
              onClick={() => closeEditor(editing.trim())}
            >
              Done Editing
            </DrawerButton>
            <DrawerButton
              type='button'
              tone='secondary'
              onClick={() => closeEditor(edited)}
            >
              Cancel
            </DrawerButton>
          </>
        ) : (
          <>
            <DrawerButton
              type='button'
              tone='primary'
              onClick={draft.apply}
              disabled={draft.isPending}
            >
              {draft.isPending ? (
                <>
                  <Loader2
                    aria-hidden='true'
                    className='h-3.5 w-3.5 animate-spin'
                  />
                  Saving…
                </>
              ) : (
                saveLabel
              )}
            </DrawerButton>
            {shownText === null ? null : (
              <>
                <DrawerButton
                  type='button'
                  ref={restoreFocus}
                  tone='secondary'
                  disabled={draft.isPending}
                  onClick={() => setEditing(shownText)}
                >
                  Edit
                </DrawerButton>
                <DrawerButton
                  type='button'
                  tone='secondary'
                  onClick={() => {
                    void copy(shownText);
                  }}
                >
                  {copied ? 'Copied' : `Copy ${fieldName}`}
                </DrawerButton>
              </>
            )}
            <DrawerButton
              type='button'
              tone='ghost'
              onClick={draft.discard}
              disabled={draft.isPending}
            >
              Discard
            </DrawerButton>
          </>
        )}
      </div>
    </ContentSurfaceCard>
  );
}
