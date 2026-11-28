'use client';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Textarea,
} from '@jovie/ui';
import { Check, ChevronDown, Copy, Loader2, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/components/feedback';
import { DrawerButton, DrawerSurfaceCard } from '@/components/molecules/drawer';
import { LINEAR_SURFACE } from '@/features/dashboard/tokens';
import { LYRICS_FORMAT_LABELS, type LyricsFormat } from '@/lib/lyrics/types';
import { useAutoSave } from '@/lib/pacer/hooks/useAutoSave';
import { cn } from '@/lib/utils';
import { ReleaseSaveStatusRow } from './ReleaseSaveStatusRow';
import type { ReleaseSaveFeedback } from './utils';
import { createSaveFeedback, createVoidRetryHandler } from './utils';

/** Auto-save debounce delay in milliseconds */
const AUTO_SAVE_DELAY_MS = 1500;

/**
 * The section keeps its own "what the server has" baseline, so the hook must
 * never skip a save because the text matches an older acknowledged payload.
 */
const neverEqual = () => false;

/** All available format options in display order */
const FORMAT_OPTIONS: LyricsFormat[] = ['apple-music', 'deezer', 'genius'];

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type ActionFeedback = ReleaseSaveFeedback | null;

interface ReleaseLyricsSectionProps {
  readonly releaseId: string;
  readonly lyrics?: string;
  readonly isEditable: boolean;
  readonly isSaving?: boolean;
  readonly variant?: 'card' | 'flat';
  readonly onSaveLyrics?: (releaseId: string, lyrics: string) => Promise<void>;
  readonly onFormatLyrics?: (
    releaseId: string,
    lyrics: string,
    format: LyricsFormat
  ) => Promise<string[]>;
}

/**
 * Keyed on the release so a release switch unmounts the old editor. The
 * unmount flush then saves the old release's pending text to the old release
 * id, and the new release starts from clean state.
 */
export function ReleaseLyricsSection(props: ReleaseLyricsSectionProps) {
  return <ReleaseLyricsEditor key={props.releaseId} {...props} />;
}

function ReleaseLyricsEditor({
  releaseId,
  lyrics,
  isEditable,
  isSaving = false,
  variant = 'card',
  onSaveLyrics,
  onFormatLyrics,
}: ReleaseLyricsSectionProps) {
  const propLyrics = lyrics ?? '';
  const [draftLyrics, setDraftLyrics] = useState(propLyrics);
  // Last text known to be on the server: an adopted prop or an acked save.
  const [baselineLyrics, setBaselineLyrics] = useState(propLyrics);
  const [seenPropLyrics, setSeenPropLyrics] = useState(propLyrics);
  const [isCopying, setIsCopying] = useState(false);
  const [isFormatting, setIsFormatting] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [actionFeedback, setActionFeedback] = useState<ActionFeedback>(null);
  const [selectedFormat, setSelectedFormat] =
    useState<LyricsFormat>('apple-music');

  const savedIndicatorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const isMountedRef = useRef(true);

  // Adopt an external lyrics change (format result, refetch) only while the
  // draft has no local edits. A stale prop arriving during a save round-trip
  // must not overwrite text typed since that save was sent.
  if (propLyrics !== seenPropLyrics) {
    setSeenPropLyrics(propLyrics);
    setBaselineLyrics(propLyrics);
    if (draftLyrics === baselineLyrics) {
      setDraftLyrics(propLyrics);
      setSaveStatus('idle');
      setActionFeedback(null);
    }
  }

  const flushRef = useRef<() => Promise<void>>(async () => {});
  const retrySave = useCallback(async () => {
    try {
      await flushRef.current();
    } catch {
      // saveLyrics already surfaced the failure.
    }
  }, []);

  const saveLyrics = useCallback(
    async (text: string) => {
      if (!onSaveLyrics) return;

      if (savedIndicatorTimerRef.current) {
        clearTimeout(savedIndicatorTimerRef.current);
        savedIndicatorTimerRef.current = null;
      }
      setSaveStatus('saving');
      setActionFeedback(null);
      try {
        await onSaveLyrics(releaseId, text);
      } catch (error) {
        if (isMountedRef.current) {
          setSaveStatus('error');
          const message = 'Failed to save lyrics. Your draft is still here.';
          setActionFeedback(
            createSaveFeedback(
              message,
              'Retry save',
              createVoidRetryHandler(retrySave)
            )
          );
          toast.error(message);
        }
        throw error;
      }

      if (!isMountedRef.current) return;
      setBaselineLyrics(text);
      setSaveStatus('saved');
      setActionFeedback(null);

      // Clear "Saved" indicator after 2s
      savedIndicatorTimerRef.current = setTimeout(
        () => setSaveStatus('idle'),
        2000
      );
    },
    [onSaveLyrics, releaseId, retrySave]
  );

  // Pacer-backed autosave. The section owns its own retry affordance, so the
  // hook makes a single attempt per revision.
  const {
    save: queueSave,
    flush: flushSave,
    cancel: cancelSave,
  } = useAutoSave<string>({
    saveFn: saveLyrics,
    wait: AUTO_SAVE_DELAY_MS,
    maxRetries: 1,
    isEqual: neverEqual,
  });

  useEffect(() => {
    flushRef.current = flushSave;
  }, [flushSave]);

  // Flush (never drop) a pending edit when the editor unmounts: drawer close,
  // section collapse, route change, or a release switch (see key above).
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (savedIndicatorTimerRef.current) {
        clearTimeout(savedIndicatorTimerRef.current);
      }
      void flushRef.current().catch(() => {
        // React cleanup cannot surface a failed save.
      });
    };
  }, []);

  const handleDraftChange = useCallback(
    (nextLyrics: string) => {
      setDraftLyrics(nextLyrics);
      setActionFeedback(null);
      setSaveStatus(current => (current === 'saving' ? current : 'idle'));

      if (!isEditable || !onSaveLyrics) return;
      if (nextLyrics === baselineLyrics) {
        // Back to what the server already has: nothing left to save.
        cancelSave();
        return;
      }
      queueSave(nextLyrics);
    },
    [baselineLyrics, cancelSave, isEditable, onSaveLyrics, queueSave]
  );

  const handleFormatRef = useRef<(format: LyricsFormat) => Promise<void>>(
    async () => {}
  );
  const handleFormat = useCallback(
    async (format: LyricsFormat) => {
      if (!onFormatLyrics || !draftLyrics.trim()) return;
      setSelectedFormat(format);
      try {
        // Persist any pending edit first so the formatted result that comes
        // back through the lyrics prop is adopted instead of treated as stale.
        await flushSave();
      } catch {
        // saveLyrics already surfaced the failure; keep the draft as typed.
        return;
      }
      setIsFormatting(true);
      setActionFeedback(null);
      try {
        const changes = await onFormatLyrics(releaseId, draftLyrics, format);
        if (changes.length > 0) {
          toast.info(changes.join(' · '));
        }
        setActionFeedback(null);
      } catch {
        const message =
          'Unable to format lyrics right now. Your draft is still here.';
        setActionFeedback(
          createSaveFeedback(
            message,
            'Retry format',
            createVoidRetryHandler(() => handleFormatRef.current(format))
          )
        );
        toast.error(message);
      } finally {
        setIsFormatting(false);
      }
    },
    [onFormatLyrics, releaseId, draftLyrics, flushSave]
  );
  useEffect(() => {
    handleFormatRef.current = handleFormat;
  }, [handleFormat]);

  const handleCopy = useCallback(async () => {
    if (!draftLyrics.trim()) {
      toast.info('Add lyrics before copying');
      return;
    }
    try {
      setIsCopying(true);
      await navigator.clipboard.writeText(draftLyrics);
      toast.success('Lyrics copied');
    } catch {
      toast.error('Unable to copy lyrics');
    } finally {
      setIsCopying(false);
    }
  }, [draftLyrics]);

  const isActionsDisabled = !draftLyrics.trim() || isSaving;
  const showFormatOptions = isEditable && onFormatLyrics;

  return (
    <DrawerSurfaceCard
      variant={variant}
      className={cn(
        variant === 'card' && LINEAR_SURFACE.drawerCardSm,
        'overflow-hidden'
      )}
    >
      <div className='space-y-2.5 p-3'>
        <Textarea
          placeholder='Paste your lyrics here'
          value={draftLyrics}
          onChange={event => handleDraftChange(event.target.value)}
          rows={draftLyrics ? 10 : 4}
          disabled={!isEditable || isSaving}
        />
        {/* Auto-save status indicator */}
        <div className='min-h-6'>
          <ReleaseSaveStatusRow status={saveStatus} feedback={actionFeedback} />
        </div>
      </div>

      <div className='flex flex-wrap items-center gap-2 border-t border-(--app-shell-frame-seam) px-3 py-2.5'>
        <DrawerButton
          type='button'
          disabled={isActionsDisabled || isCopying}
          onClick={handleCopy}
        >
          {isCopying ? (
            <Check className='h-3.5 w-3.5 text-success' />
          ) : (
            <Copy className='h-3.5 w-3.5' />
          )}
          {isCopying ? 'Copied!' : 'Copy'}
        </DrawerButton>

        {showFormatOptions && (
          <div className='inline-flex items-center gap-1'>
            <DrawerButton
              type='button'
              disabled={isActionsDisabled || isFormatting}
              onClick={() => handleFormat(selectedFormat)}
            >
              {isFormatting ? (
                <Loader2 className='h-3.5 w-3.5 animate-spin' />
              ) : (
                <Sparkles className='h-3.5 w-3.5' />
              )}
              {isFormatting
                ? 'Formatting…'
                : `Format: ${LYRICS_FORMAT_LABELS[selectedFormat]}`}
            </DrawerButton>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <DrawerButton
                  type='button'
                  size='icon'
                  disabled={isActionsDisabled || isFormatting}
                  aria-label='Choose Format'
                >
                  <ChevronDown className='h-3.5 w-3.5' />
                </DrawerButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end'>
                {FORMAT_OPTIONS.map(format => (
                  <DropdownMenuItem
                    key={format}
                    onClick={() => handleFormat(format)}
                    disabled={isFormatting}
                  >
                    <Sparkles className='h-3.5 w-3.5' />
                    {LYRICS_FORMAT_LABELS[format]}
                    {format === selectedFormat && (
                      <Check className='ml-auto h-3.5 w-3.5 text-success' />
                    )}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <div className='px-2 py-1.5 text-2xs text-tertiary-token'>
                  Formats lyrics for the selected platform
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
    </DrawerSurfaceCard>
  );
}
