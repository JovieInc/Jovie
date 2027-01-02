'use client';

import { Button, Skeleton } from '@jovie/ui';
import type { OperationStatus } from '@jovie/ui/lib/utils';
import { ChevronDown } from 'lucide-react';
import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LogoLoader } from '@/components/atoms/LogoLoader';
import {
  type ProfileEditPreview,
  ProfileEditPreviewCard,
} from '@/components/features/dashboard/organisms/ProfileEditPreviewCard';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { isLockedToolOutput } from '@/lib/chat/locked-tool-output';
import { withoutSupersededFailures } from '@/lib/chat/superseded-tool-events';
import { resolveToolFailurePresentation } from '@/lib/chat/tool-errors';
import {
  encodeToolEvents,
  type PersistedToolEvent,
} from '@/lib/chat/tool-events';
import { getToolUiConfig } from '@/lib/chat/tool-ui-registry';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import { env } from '@/lib/env-client';
import { opsCardFromToolOutput } from '@/lib/ovie/ops-card';
import { addBreadcrumb } from '@/lib/sentry/client-lite';
import type { PitchEdit, PitchSource } from '@/lib/services/pitch/sheet';
import { isVideoRecordingProposalPayload } from '@/lib/teleprompter/types';
import { cn } from '@/lib/utils';
import { ChatAlbumArtCard } from './components/ChatAlbumArtCard';
import { ChatAnalyticsCard } from './components/ChatAnalyticsCard';
import { ChatAvatarUploadCard } from './components/ChatAvatarUploadCard';
import { ChatFeedbackControl } from './components/ChatFeedbackControl';
import { ChatLinkConfirmationCard } from './components/ChatLinkConfirmationCard';
import { ChatLinkRemovalCard } from './components/ChatLinkRemovalCard';
import { ChatMerchActionCard } from './components/ChatMerchActionCard';
import {
  ChatMerchSelectionCard,
  isChatMerchSelectionResult,
} from './components/ChatMerchCard';
import { ChatOpsDataCard } from './components/ChatOpsDataCard';
import { ChatVideoRecordingProposalCard } from './components/ChatVideoRecordingProposalCard';
import {
  merchOutcomeStatusTitle,
  renderMerchGenerationArtifact,
} from './merch-tool-artifacts';
import { resolveToolStatuses } from './tool-status';
import type {
  ChatInsightsToolResult,
  MessagePart,
  SocialLinkRemovalToolResult,
  SocialLinkToolResult,
} from './types';
import { isChatAlbumArtToolResult } from './types';

type ToolRendererVariant = 'chat' | 'inline';

/**
 * Feedback context for 👍/👎 votes on tool/skill results (JOV #11460).
 * Provided by the authenticated chat surface; absent = controls hidden.
 */
export interface ChatToolFeedbackContext {
  readonly messageId: string;
  readonly turnId?: string;
  readonly conversationId?: string;
}

interface ToolPartsRendererProps {
  readonly onRetry?: () => void;
  readonly isThinking?: boolean;
  readonly isStreaming?: boolean;
  readonly parts: readonly MessagePart[];
  readonly profileId?: string;
  readonly variant: ToolRendererVariant;
  readonly hasMessageText?: boolean;
  readonly feedback?: ChatToolFeedbackContext;
}

/** Tool states that accept feedback (in-flight work is not votable). */
const FEEDBACK_ELIGIBLE_STATES: ReadonlySet<PersistedToolEvent['state']> =
  new Set(['succeeded', 'failed']);

function ToolEventFeedback({
  event,
  feedback,
  className,
}: Readonly<{
  event: PersistedToolEvent;
  feedback: ChatToolFeedbackContext | undefined;
  className?: string;
}>) {
  if (!feedback || !FEEDBACK_ELIGIBLE_STATES.has(event.state)) {
    return null;
  }

  return (
    <ChatFeedbackControl
      messageId={feedback.messageId}
      turnId={feedback.turnId}
      conversationId={feedback.conversationId}
      toolCallId={event.toolCallId}
      toolName={event.toolName}
      className={className}
    />
  );
}

function isInsightsResult(result: unknown): result is ChatInsightsToolResult {
  return (
    typeof result === 'object' &&
    result !== null &&
    'success' in result &&
    'insights' in result &&
    Array.isArray(result.insights)
  );
}

function isSocialLinkResult(result: unknown): result is SocialLinkToolResult {
  return (
    typeof result === 'object' &&
    result !== null &&
    'platform' in result &&
    'normalizedUrl' in result &&
    'originalUrl' in result
  );
}

function isSocialLinkRemovalResult(
  result: unknown
): result is SocialLinkRemovalToolResult {
  return (
    typeof result === 'object' &&
    result !== null &&
    'linkId' in result &&
    'platform' in result &&
    'url' in result
  );
}

/**
 * Plan-locked tool result (GH #13304): success-shaped output carrying
 * `locked: true`. Renders as a quiet status row + one upgrade prompt,
 * never an error.
 */
function isLockedToolEvent(event: PersistedToolEvent): boolean {
  return event.state === 'succeeded' && isLockedToolOutput(event.output);
}

function getLockedPlanRequired(event: PersistedToolEvent): string {
  const plan = event.output?.plan_required;
  return plan === 'Max' || plan === 'Enterprise' ? plan : PRO_PLAN_DISPLAY_NAME;
}

function getToolStatusTitle(event: PersistedToolEvent): string {
  const config = getToolUiConfig(event.toolName);

  if (isLockedToolEvent(event)) {
    return `${config.label} is a ${getLockedPlanRequired(event)} feature`;
  }

  switch (event.state) {
    case 'running':
      return config.loadingTitle ?? config.label;
    case 'failed':
      return config.errorTitle ?? `${config.label} Failed`;
    case 'denied':
      return `${config.label} denied`;
    case 'needs-approval':
      return `${config.label} needs your OK`;
    case 'succeeded':
      return (
        merchOutcomeStatusTitle(event) ?? config.successTitle ?? config.label
      );
  }
}

function getToolStatusBody(event: PersistedToolEvent): string | undefined {
  if (isLockedToolEvent(event)) {
    const feature = getToolUiConfig(event.toolName).label;
    return `${feature} requires the ${getLockedPlanRequired(event)} plan.`;
  }
  if (event.state === 'needs-approval')
    return 'Approval required before continuing.';
  if (event.state !== 'failed') return undefined;
  return resolveToolFailurePresentation({
    toolName: event.toolName,
    errorCode: event.errorCode,
    retryable: event.retryable,
  }).body;
}

function getToolStatusNextStep(event: PersistedToolEvent): string | undefined {
  if (event.state !== 'failed' || event.retryable !== true) {
    return undefined;
  }

  return resolveToolFailurePresentation({
    toolName: event.toolName,
    errorCode: event.errorCode,
    retryable: event.retryable,
  }).nextStep;
}

function isVerboseToolModeEnabled(): boolean {
  if (env.IS_DEV) return true;
  if (typeof globalThis.window === 'undefined') return false;

  const browserWindow = globalThis.window;
  const isVerboseQueryEnabled =
    new URLSearchParams(browserWindow.location.search).get('chatVerbose') ===
    '1';

  try {
    return (
      isVerboseQueryEnabled ||
      browserWindow.localStorage.getItem('jovie:chat-verbose') === '1'
    );
  } catch {
    return isVerboseQueryEnabled;
  }
}

/**
 * A tool whose completion was never confirmed is internal bookkeeping, not
 * something to show a user ("Merch source: status unknown / Completion has not
 * been confirmed" was a reported defect). Hidden unless verbose mode is on.
 */
export function isUnconfirmedToolStatus(
  event: PersistedToolEvent,
  status: OperationStatus
): boolean {
  return (
    !isLockedToolEvent(event) &&
    (status === 'unknown' ||
      (event.state === 'succeeded' && status === 'pending'))
  );
}

function activityTitle(event: PersistedToolEvent, status: OperationStatus) {
  if (isUnconfirmedToolStatus(event, status)) {
    return `${getToolUiConfig(event.toolName).label}: ${status === 'pending' ? 'saving result' : 'status unknown'}`;
  }
  return getToolStatusTitle(event).replace(/(?:…|\.\.\.)$/, '');
}

function ToolActivityRow({
  event,
  status,
  feedback,
  onRetry,
  showTitle,
}: Readonly<{
  showTitle: boolean;
  event: PersistedToolEvent;
  status: OperationStatus;
  feedback?: ChatToolFeedbackContext;
  onRetry?: () => void;
}>) {
  const title = activityTitle(event, status);
  const body = isUnconfirmedToolStatus(event, status)
    ? 'Completion has not been confirmed.'
    : getToolStatusBody(event);
  const nextStep = getToolStatusNextStep(event);
  return (
    <div
      className='system-b-chat-activity-row'
      data-testid='tool-status-row'
      data-tool-name={event.toolName}
      data-tool-state={event.state}
      data-operation-status={status}
      data-tool-locked={isLockedToolEvent(event) || undefined}
    >
      <div className='system-b-chat-activity-copy'>
        {(showTitle || !body) && (
          <div className='system-b-chat-activity-title' title={title}>
            {title}
          </div>
        )}
        {body && (
          <div className='system-b-chat-activity-body'>
            {body}
            {nextStep && nextStep !== body ? ` ${nextStep}` : null}
          </div>
        )}
      </div>
      {event.state === 'failed' && event.retryable === true && onRetry && (
        <Button
          className='shrink-0 whitespace-nowrap'
          size='sm'
          type='button'
          onClick={onRetry}
        >
          Try Again
        </Button>
      )}
      <ToolEventFeedback event={event} feedback={feedback} />
    </div>
  );
}

// The clock never selects a step. A mounted history row has no live start.
function useTurnSeconds(active: boolean) {
  const [seconds, setSeconds] = useState<number>();
  useEffect(() => {
    if (!active) return;
    const since = Date.now();
    const tick = () => setSeconds(Math.floor((Date.now() - since) / 1000));
    tick();
    const interval = setInterval(tick, 1000);
    return () => {
      clearInterval(interval);
      tick();
    };
  }, [active]);
  return seconds;
}

function ToolActivityFeed({
  events: allEvents,
  artifactIds,
  statuses,
  variant,
  feedback,
  isStreaming,
  isThinking,
  onRetry,
  hasMessageText,
}: Readonly<{
  events: readonly PersistedToolEvent[];
  artifactIds: ReadonlySet<string>;
  statuses: ReadonlyMap<string, OperationStatus>;
}> &
  Omit<ToolPartsRendererProps, 'parts'>) {
  const verbose = isVerboseToolModeEnabled();
  const statusOf = (event: PersistedToolEvent) =>
    statuses.get(event.toolCallId) ?? 'unknown';
  const events = allEvents.filter(
    event => verbose || !isUnconfirmedToolStatus(event, statusOf(event))
  );
  const running = events.findLast(event => statusOf(event) === 'working');
  const failure = events.findLast(event => event.state === 'failed');
  const attention = events.findLast(
    event =>
      isLockedToolEvent(event) ||
      event.state === 'needs-approval' ||
      event.state === 'denied'
  );
  const current = running ?? failure ?? attention ?? events.at(-1);
  const active = Boolean(isStreaming || isThinking);
  const busy = active && !failure && !attention;
  const visible = Boolean(current || isThinking || (active && !hasMessageText));
  const seconds = useTurnSeconds(active && visible);
  const title = current
    ? activityTitle(current, statusOf(current))
    : 'Thinking';
  const [disclosure, setDisclosure] = useState<{ id: string; open: boolean }>();
  const selected = failure ?? attention ?? current;
  const id = `${selected?.toolCallId}:${selected?.state}`;
  const expanded =
    disclosure?.id === id ? disclosure.open : Boolean(failure || attention);
  const listId = useId();
  const words = useRef<HTMLSpanElement>(null);
  const stepKey = `${current?.toolCallId}:${title}`;
  const previous = useRef({ title, stepKey });
  useLayoutEffect(() => {
    if (!visible) return;
    const node = words.current;
    const frame = node?.parentElement;
    const label = frame?.parentElement;
    if (!node || !frame || !label) return;
    // Measure intrinsic text width even while the previous label is clipping it.
    const measure = () => {
      label.style.width = `${Math.ceil(node.getBoundingClientRect().width)}px`;
    };
    measure();
    if (previous.current.stepKey !== stepKey) {
      frame.dataset.previous = previous.current.title;
      previous.current = { title, stepKey };
    }
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [stepKey, title, visible]);
  if (!visible) return null;
  const summary = [
    !busy && events.length > 1 ? `${events.length} steps` : null,
    seconds === undefined ? null : `${seconds}s`,
  ]
    .filter(Boolean)
    .join(', ');
  const status = current && statusOf(current);
  return (
    <div
      data-testid='tool-activity-feed'
      data-tool-count={events.length}
      data-variant={variant}
      className='system-b-chat-activity-feed'
    >
      <div
        className={cn(
          'system-b-chat-working-line',
          !current && 'system-b-chat-loading-indicator'
        )}
        data-testid={!current ? 'chat-loading-indicator' : undefined}
        data-busy={busy}
      >
        <LogoLoader
          size='compact'
          decorativeState={busy || running ? 'thinking' : 'idle'}
        />
        <span
          role='status'
          aria-live='polite'
          aria-atomic='true'
          aria-label={current ? undefined : 'Jovie Is Responding'}
          data-testid={current && !expanded ? 'tool-status-row' : undefined}
          data-operation-status={status}
          data-tool-state={current?.state}
          data-tool-name={current?.toolName}
          className='system-b-chat-working-label'
        >
          <span key={stepKey} className='system-b-chat-working-clip'>
            <span
              ref={words}
              data-light={title}
              className='system-b-chat-activity-title'
            >
              {title}
            </span>
          </span>
        </span>
        <span aria-hidden='true'>{summary}</span>
        {current && !busy ? (
          <Button
            type='button'
            variant='ghost'
            size='icon-xs'
            aria-expanded={expanded}
            aria-controls={listId}
            aria-label={`${expanded ? 'Hide' : 'Show'} steps for ${title}${summary ? ', ' + summary : ''}`}
            onClick={() => setDisclosure({ id, open: !expanded })}
          >
            <ChevronDown size={14} aria-hidden='true' />
          </Button>
        ) : null}
        {!expanded && current && !artifactIds.has(current.toolCallId) && (
          <ToolEventFeedback event={current} feedback={feedback} />
        )}
      </div>
      <div id={listId} hidden={!expanded}>
        {expanded &&
          events.map(event => (
            <ToolActivityRow
              showTitle={events.length > 1}
              key={event.toolCallId}
              event={event}
              status={statusOf(event)}
              feedback={
                artifactIds.has(event.toolCallId) ? undefined : feedback
              }
              onRetry={onRetry}
            />
          ))}
      </div>
    </div>
  );
}

function isPitchOutput(value: unknown): value is {
  readonly edits?: Record<string, PitchEdit>;
  readonly releaseTitle?: string;
  readonly pitch?: {
    readonly target: string;
    readonly platform: string | null;
    readonly destinationLabel: string;
    readonly audience: string;
    readonly subjectLine: string | null;
    readonly body: string;
    readonly generatedAt: string;
    readonly modelUsed: string;
  };
  readonly pitches?: {
    readonly spotify: string;
    readonly appleMusic: string;
    readonly amazon: string;
    readonly generic: string;
  };
  readonly success: true;
} {
  if (!isRecord(value) || value.success !== true) {
    return false;
  }

  if (
    value.releaseTitle !== undefined &&
    typeof value.releaseTitle !== 'string'
  ) {
    return false;
  }

  if (
    value.edits !== undefined &&
    (!isRecord(value.edits) ||
      !Object.values(value.edits).every(
        edit =>
          isRecord(edit) &&
          typeof edit.body === 'string' &&
          (edit.subjectLine === null || typeof edit.subjectLine === 'string') &&
          typeof edit.count === 'number'
      ))
  )
    return false;
  if (isRecord(value.pitch)) {
    return (
      typeof value.pitch.target === 'string' &&
      (typeof value.pitch.platform === 'string' ||
        value.pitch.platform === null) &&
      typeof value.pitch.destinationLabel === 'string' &&
      typeof value.pitch.audience === 'string' &&
      (typeof value.pitch.subjectLine === 'string' ||
        value.pitch.subjectLine === null) &&
      typeof value.pitch.body === 'string' &&
      typeof value.pitch.generatedAt === 'string' &&
      typeof value.pitch.modelUsed === 'string'
    );
  }

  if (!isRecord(value.pitches)) {
    return false;
  }

  return (
    typeof value.pitches.spotify === 'string' &&
    typeof value.pitches.appleMusic === 'string' &&
    typeof value.pitches.amazon === 'string' &&
    typeof value.pitches.generic === 'string'
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type ArtifactRenderer = (
  event: PersistedToolEvent,
  profileId?: string
) => ReactNode;

function renderProfileEditArtifact(
  event: PersistedToolEvent,
  profileId?: string
): ReactNode {
  if (!profileId || !event.output?.success || !event.output.preview) {
    return null;
  }

  return (
    <ProfileEditPreviewCard
      // One card per proposal: another draft never inherits this decision.
      key={event.toolCallId}
      preview={event.output.preview as ProfileEditPreview}
      profileId={profileId}
      toolCallId={event.toolCallId}
    />
  );
}

function renderAvatarUploadArtifact(event: PersistedToolEvent): ReactNode {
  return event.output?.success ? <ChatAvatarUploadCard /> : null;
}

function renderInsightsArtifact(event: PersistedToolEvent): ReactNode {
  return isInsightsResult(event.output) ? (
    <ChatAnalyticsCard result={event.output} />
  ) : null;
}

function renderSocialLinkArtifact(
  event: PersistedToolEvent,
  profileId?: string
): ReactNode {
  if (!profileId || !isSocialLinkResult(event.output)) {
    return null;
  }

  return (
    <ChatLinkConfirmationCard
      profileId={profileId}
      platform={event.output.platform}
      normalizedUrl={event.output.normalizedUrl}
      originalUrl={event.output.originalUrl}
      toolCallId={event.toolCallId}
    />
  );
}

function renderSocialLinkRemovalArtifact(
  event: PersistedToolEvent,
  profileId?: string
): ReactNode {
  if (!profileId || !isSocialLinkRemovalResult(event.output)) {
    return null;
  }

  return (
    <ChatLinkRemovalCard
      profileId={profileId}
      linkId={event.output.linkId}
      platform={event.output.platform}
      url={event.output.url}
    />
  );
}

function renderAlbumArtArtifact(
  event: PersistedToolEvent,
  profileId?: string
): ReactNode {
  if (!profileId || !isChatAlbumArtToolResult(event.output)) {
    return null;
  }

  return <ChatAlbumArtCard result={event.output} profileId={profileId} />;
}

// The editor only loads once a pitch is on screen, so opening the app never
// pays for it.
const ChatPitchCard = dynamic(
  () => import('./components/ChatPitchCard').then(mod => mod.ChatPitchCard),
  {
    loading: () => <Skeleton height='h-24' rounded='lg' />,
  }
);

type PitchArtifact = PersistedToolEvent & { additional?: PitchSource[] };

// Only combine successful pitches for the same song in this message.
// Leave the persisted events and activity rows intact.
function groupPitchArtifacts(events: readonly PersistedToolEvent[]) {
  const groups = new Map<string, PitchSource[]>();
  const result: PitchArtifact[] = [];
  for (const event of events) {
    if (
      event.toolName !== 'generateReleasePitch' ||
      event.state !== 'succeeded' ||
      isLockedToolEvent(event) ||
      !isPitchOutput(event.output) ||
      !event.output.releaseTitle
    ) {
      result.push(event);
      continue;
    }
    const song = event.output.releaseTitle;
    const group = groups.get(song);
    if (group) {
      group.push({ ...event.output, toolCallId: event.toolCallId });
    } else {
      const additional: PitchSource[] = [];
      groups.set(song, additional);
      result.push({ ...event, additional });
    }
  }
  return result;
}

function renderReleasePitchArtifact(event: PitchArtifact): ReactNode {
  if (!isPitchOutput(event.output)) {
    return null;
  }

  return (
    <ChatPitchCard
      state='success'
      releaseTitle={event.output.releaseTitle}
      additional={event.additional}
      toolCallId={event.toolCallId}
      edits={event.output.edits}
      pitch={event.output.pitch}
      pitches={event.output.pitches}
    />
  );
}

function renderMerchSelectionArtifact(
  event: PersistedToolEvent,
  profileId?: string
): ReactNode {
  if (!isChatMerchSelectionResult(event.output)) {
    return null;
  }

  return <ChatMerchSelectionCard result={event.output} profileId={profileId} />;
}

interface MerchActionToolResult {
  readonly success: true;
  readonly action:
    | 'publish_merch'
    | 'archive_merch'
    | 'unpause_merch'
    | 'pause_merch';
  readonly merchCardId: string;
  readonly title: string;
  readonly currentStatus: string;
  readonly retailPrice: string;
}

function isMerchActionResult(result: unknown): result is MerchActionToolResult {
  return (
    typeof result === 'object' &&
    result !== null &&
    (result as { success?: unknown }).success === true &&
    typeof (result as { action?: unknown }).action === 'string' &&
    typeof (result as { merchCardId?: unknown }).merchCardId === 'string'
  );
}

function merchActionFromToolName(
  toolName: string
): 'publish' | 'archive' | 'unpause' | 'pause' | null {
  switch (toolName) {
    case 'publishMerchCard':
      return 'publish';
    case 'unpauseMerchCard':
      return 'unpause';
    case 'pauseMerchCard':
      return 'pause';
    case 'deleteOrArchiveMerchCard':
      return 'archive';
    default:
      return null;
  }
}

function renderMerchActionArtifact(
  event: PersistedToolEvent,
  profileId?: string
): ReactNode {
  if (!profileId || !isMerchActionResult(event.output)) {
    return null;
  }

  const action = merchActionFromToolName(event.toolName);
  if (!action) return null;

  return (
    <ChatMerchActionCard
      profileId={profileId}
      merchCardId={event.output.merchCardId}
      action={action}
      title={event.output.title}
      currentStatus={event.output.currentStatus}
      retailPrice={event.output.retailPrice}
      toolCallId={event.toolCallId}
    />
  );
}

function renderVideoRecordingArtifact(
  event: PersistedToolEvent,
  profileId?: string
): ReactNode {
  if (!profileId || !isVideoRecordingProposalPayload(event.output)) {
    return null;
  }

  return (
    <ChatVideoRecordingProposalCard
      profileId={profileId}
      payload={event.output}
    />
  );
}

const ARTIFACT_RENDERERS: Partial<Record<string, ArtifactRenderer>> = {
  proposeAvatarUpload: event => renderAvatarUploadArtifact(event),
  proposeVideoRecording: (event, profileId) =>
    renderVideoRecordingArtifact(event, profileId),
  proposeProfileEdit: (event, profileId) =>
    renderProfileEditArtifact(event, profileId),
  proposeSocialLink: (event, profileId) =>
    renderSocialLinkArtifact(event, profileId),
  proposeSocialLinkRemoval: (event, profileId) =>
    renderSocialLinkRemovalArtifact(event, profileId),
  showTopInsights: event => renderInsightsArtifact(event),
  generateAlbumArt: (event, profileId) =>
    renderAlbumArtArtifact(event, profileId),
  generateReleasePitch: event => renderReleasePitchArtifact(event),
  createMerch: (event, profileId) =>
    renderMerchGenerationArtifact(event, profileId),
  previewMerchOptions: (event, profileId) =>
    renderMerchGenerationArtifact(event, profileId),
  selectMerchDesign: (event, profileId) =>
    renderMerchSelectionArtifact(event, profileId),
  createMerchAlternativeItem: (event, profileId) =>
    renderMerchSelectionArtifact(event, profileId),
  publishMerchCard: (event, profileId) =>
    renderMerchActionArtifact(event, profileId),
  pauseMerchCard: (event, profileId) =>
    renderMerchActionArtifact(event, profileId),
  unpauseMerchCard: (event, profileId) =>
    renderMerchActionArtifact(event, profileId),
  deleteOrArchiveMerchCard: (event, profileId) =>
    renderMerchActionArtifact(event, profileId),
};

function renderToolActivityGroups({
  events,
  profileId,
  variant,
  hasMessageText,
  feedback,
}: Readonly<{ events: readonly PersistedToolEvent[] }> &
  Omit<ToolPartsRendererProps, 'parts'>) {
  const artifactIds = new Set<string>();
  const elements: ReactNode[] = [];
  for (const event of groupPitchArtifacts(events)) {
    const config = getToolUiConfig(event.toolName);
    const opsCard =
      event.state === 'succeeded' && config.opsCard
        ? opsCardFromToolOutput(event.output)
        : null;
    // Locked results always render as status rows — artifact cards expect
    // real generation payloads.
    const artifactCard = opsCard ? (
      <ChatOpsDataCard card={{ ...opsCard, summary: undefined }} />
    ) : config.renderer === 'artifact' &&
      event.state === 'succeeded' &&
      !isLockedToolEvent(event) ? (
      ARTIFACT_RENDERERS[event.toolName]?.(event, profileId)
    ) : null;

    if (!artifactCard) continue;
    artifactIds.add(event.toolCallId);
    for (const { toolCallId } of event.additional ?? [])
      if (toolCallId) artifactIds.add(toolCallId);
    elements.push(
      <div
        key={event.toolCallId}
        className={cn(hasMessageText && variant === 'chat' && 'mt-3')}
      >
        {artifactCard}
        <ToolEventFeedback
          event={event}
          feedback={feedback}
          className='mt-1 opacity-0 transition-opacity duration-subtle focus-within:opacity-100 group-hover/message:opacity-100'
        />
      </div>
    );
  }

  // One upgrade prompt per message, never stacked — even when the model
  // touched multiple locked tools (GH #13304).
  const firstLocked = events.find(isLockedToolEvent);
  if (firstLocked) {
    const planRequired = getLockedPlanRequired(firstLocked);
    elements.push(
      <div
        key='plan-upgrade-prompt'
        data-testid='chat-plan-upgrade-prompt'
        className='mt-2'
      >
        <UpgradeButton size='sm' variant='secondary'>
          Upgrade to {planRequired}
        </UpgradeButton>
      </div>
    );
  }

  return { elements, artifactIds };
}

export function getRenderableToolEvents(parts: readonly MessagePart[]) {
  // Both streamed and rehydrated parts pass here. Keep raw notes for the model
  // and persistence. Only registered cards and authored status copy reach chat.
  return (encodeToolEvents(parts) ?? []).filter(
    event => !getToolUiConfig(event.toolName).hidden
  );
}

export function ToolPartsRenderer({
  isThinking,
  onRetry,
  parts,
  isStreaming = false,
  profileId,
  variant,
  hasMessageText = false,
  feedback,
}: ToolPartsRendererProps) {
  const events = useMemo(
    () => withoutSupersededFailures(getRenderableToolEvents(parts)),
    [parts]
  );
  const statuses = useMemo(
    () => resolveToolStatuses(events, parts, isStreaming),
    [events, parts, isStreaming]
  );
  const loggedFallbackToolCallsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    for (const event of events) {
      const config = getToolUiConfig(event.toolName);
      const shouldLogFallback =
        config.renderer === 'status' || event.state !== 'succeeded';

      if (
        shouldLogFallback &&
        !loggedFallbackToolCallsRef.current.has(event.toolCallId)
      ) {
        loggedFallbackToolCallsRef.current.add(event.toolCallId);
        addBreadcrumb({
          category: 'ai-chat',
          message: 'Rendered generic tool fallback',
          level: 'info',
          data: {
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            state: event.state,
            variant,
          },
        });
      }
    }
  }, [events, variant]);

  const { elements, artifactIds } = renderToolActivityGroups({
    events,
    profileId,
    variant,
    hasMessageText,
    feedback,
  });
  return (
    <>
      <ToolActivityFeed
        artifactIds={artifactIds}
        events={events}
        statuses={statuses}
        variant={variant}
        isThinking={isThinking}
        isStreaming={isStreaming}
        feedback={feedback}
        onRetry={onRetry}
        hasMessageText={hasMessageText}
      />
      {elements}
    </>
  );
}
