import type { PersistedToolEvent } from '@/lib/chat/tool-events';
import {
  PRESENCE_BUILD_STEPS,
  PRESENCE_BUILD_TOOL_NAMES,
  type PresenceBuildStepId,
} from './constants';
import { customerFacts } from './customer-facts';
import type { PresenceBuildArtifact, PresenceBuildStepState } from './types';

const toolCallId = (stepId: PresenceBuildStepId) => `presence-build:${stepId}`;

export function buildRunningToolEvent(
  stepId: PresenceBuildStepId
): PersistedToolEvent {
  return {
    schemaVersion: 2,
    toolCallId: toolCallId(stepId),
    toolName: PRESENCE_BUILD_TOOL_NAMES[stepId],
    state: 'running',
    uiHint: 'artifact',
    summary: 'Working…',
    input: { stepId },
  };
}

export function buildInitialPresenceToolEvents(): PersistedToolEvent[] {
  return PRESENCE_BUILD_STEPS.map(buildRunningToolEvent);
}

export function buildSucceededToolEvent(
  stepId: PresenceBuildStepId,
  artifact: PresenceBuildArtifact
): PersistedToolEvent {
  return {
    schemaVersion: 2,
    toolCallId: toolCallId(stepId),
    toolName: PRESENCE_BUILD_TOOL_NAMES[stepId],
    state: 'succeeded',
    uiHint: 'artifact',
    summary: artifact.summary,
    input: { stepId },
    output: {
      action: 'presence_build_artifact',
      stepId,
      title: artifact.title,
      summary: artifact.summary,
      facts: customerFacts(artifact.facts),
      href: artifact.href,
      draftText: artifact.draftText,
      empty: artifact.empty ?? false,
    },
  };
}

export function buildFailedToolEvent(
  stepId: PresenceBuildStepId
): PersistedToolEvent {
  // Saved with the conversation, so it never carries the error's own words.
  const errorMessage = "Jovie couldn't finish this yet.";
  return {
    schemaVersion: 2,
    toolCallId: toolCallId(stepId),
    toolName: PRESENCE_BUILD_TOOL_NAMES[stepId],
    state: 'failed',
    uiHint: 'artifact',
    summary: errorMessage,
    errorMessage,
    retryable: true,
    input: { stepId },
  };
}

export function replaceToolEvent(
  events: readonly PersistedToolEvent[],
  next: PersistedToolEvent
): PersistedToolEvent[] {
  const index = events.findIndex(event => event.toolCallId === next.toolCallId);
  if (index < 0) return [...events, next];
  return events.map((event, i) => (i === index ? next : event));
}

export function initialStepStates(): Record<
  PresenceBuildStepId,
  PresenceBuildStepState
> {
  return Object.fromEntries(
    PRESENCE_BUILD_STEPS.map(id => [id, { id, status: 'queued' as const }])
  ) as Record<PresenceBuildStepId, PresenceBuildStepState>;
}
