import {
  type DynamicToolUIPart,
  isToolUIPart,
  type ToolUIPart,
  type UIMessage,
} from 'ai';
import type { ReactNode } from 'react';
import { CHAT_EVENT_UI_REGISTRY } from '@/lib/chat/tool-ui-registry';
import type { ChatInsightSummary } from '@/types/insights';
import {
  CHAT_STARTER_ACTION_ORDER,
  type ChatStarterActionId,
  starterActionToSuggestion,
} from './starter-actions';

export interface ArtistContext {
  readonly displayName: string;
  readonly username: string;
  readonly bio: string | null;
  readonly genres: string[];
  readonly spotifyFollowers: number | null;
  readonly spotifyPopularity: number | null;
  readonly profileViews: number;
  readonly hasSocialLinks: boolean;
  readonly hasMusicLinks: boolean;
  readonly tippingStats: {
    readonly tipClicks: number;
    readonly tipsSubmitted: number;
    readonly totalReceivedCents: number;
    readonly monthReceivedCents: number;
  };
}

/** What a living Home canvas needs from the shared chat. */
export interface HomeCanvasState {
  readonly messages: readonly MessageLike[];
  /** A turn is being submitted or streamed. */
  readonly isStreaming: boolean;
  readonly onOpenTranscript: () => void;
  /**
   * Composer carries intent (typing, picker, chips). Story First melts the
   * board while the docked composer stays (Tim 2026-11-21).
   */
  readonly composerHasIntent?: boolean;
}

/** The subset of a chat message a canvas reads; parts are untyped tool data. */
export interface MessageLike {
  readonly id: string;
  readonly role: string;
  readonly parts: readonly unknown[];
}

export interface JovieChatProps {
  readonly emptyHistory?: boolean;
  readonly enableDocumentFocus?: boolean;
  /** Profile ID for server-side context fetching (preferred) */
  readonly profileId?: string;
  /** @deprecated Use profileId instead. Client-provided artist context for backward compatibility. */
  readonly artistContext?: ArtistContext;
  /** Conversation ID to load and continue */
  readonly conversationId?: string | null;
  /** Callback when a new conversation is created */
  readonly onConversationCreate?: (
    conversationId: string,
    phase?: ChatConversationCreatePhase
  ) => void;
  /** Pre-fill and auto-submit a message on mount (e.g. from ?q= param) */
  readonly initialQuery?: string;
  /**
   * Pre-load a skill chip into the composer on mount (e.g. from cmd+k's
   * `?skill=` handoff). Applied once; the composer treats it as if the user
   * had picked the skill from the slash menu.
   */
  readonly initialSkillId?: string;
  /** Callback when the conversation title changes (e.g. after auto-generation) */
  readonly onTitleChange?: (title: string | null) => void;
  /** Artist display name for the welcome greeting */
  readonly displayName?: string;
  /** Artist avatar URL for user message bubbles */
  readonly avatarUrl?: string | null;
  /** Artist username for profile links */
  readonly username?: string;
  /** Whether the user is in their first post-onboarding chat session */
  readonly isFirstSession?: boolean;
  /**
   * Operator (OV) chat mode (JOV-4810). When set to 'ov', the client tags
   * each turn with `chatMode: 'ov'` and the server enforces an admin gate.
   * Omitted = customer (artist) mode, byte-identical to previous behavior.
   */
  readonly chatMode?: 'ov';
  /**
   * Living Home canvas shown above the docked composer before the first
   * message. Persona-neutral: Ovie passes the company loop; Jovie may pass
   * the creator loop (founder decision 2026-10-20, one mirrored shell).
   */
  readonly homeCanvas?: ReactNode | ((state: HomeCanvasState) => ReactNode);
  /**
   * `empty-state` (default): the canvas shows until the first message, then
   * the transcript takes over. `living`: the canvas stays the main surface
   * and renders each turn's generated UI in place; the transcript opens on
   * request (founder decision 2026-10-20, Q3).
   */
  readonly homeCanvasMode?: 'empty-state' | 'living';
  /**
   * Optional card pinned directly above the composer in both the Home and the
   * thread layouts (Ovie: Summer's pending ask). Return `null` from the
   * rendered element to show nothing. Absent: the layout is unchanged.
   */
  readonly composerDock?: () => ReactNode;
  /** Whether profile setup is complete, used to suppress setup quick actions. */
  readonly isProfileComplete?: boolean;
  /**
   * When the app shell owns the ambient gradient (chat routes render it at
   * the shell frame level so it bleeds behind the header to the top of the
   * content panel — #13386), the chat surface skips its own gradient layer
   * and opaque fill so the shell wash shows through. Standalone mounts
   * (profile page chat, experiments) keep the default self-owned gradient.
   */
  readonly ambientOwnedByShell?: boolean;
}

export interface ChatActionCard {
  readonly id: ChatStarterActionId;
  readonly title: string;
  readonly body: string;
  readonly actionLabel: string;
  readonly prompt: string;
}

export type ChatConversationCreatePhase = 'reserved' | 'completed';

export type ChatErrorType =
  | 'network'
  | 'rate_limit'
  | 'server'
  | 'tool'
  | 'unknown';

export interface ChatError {
  readonly type: ChatErrorType;
  readonly message: string;
  readonly retryAfter?: number;
  readonly errorCode?: string;
  readonly requestId?: string;
  readonly failedMessage?: string;
  /** Uploaded file parts retained for retry, including attachment-only turns. */
  readonly failedFiles?: FileUIPart[];
  /** Summer turn id to resend unchanged; set only when nothing was recorded. */
  readonly retryClientTurnId?: string;
  /** Tool-only failures stay inline in the thread and should not pause the composer. */
  readonly suppressComposerPause?: boolean;
}

/** Maximum allowed message length */
export const MAX_MESSAGE_LENGTH = 4000;

export interface SocialLinkToolResult {
  readonly success: boolean;
  readonly platform: {
    readonly id: string;
    readonly name: string;
    readonly icon: string;
    readonly color: string;
  };
  readonly normalizedUrl: string;
  readonly originalUrl: string;
}

export interface ChatInsightsToolResult extends ChatInsightSummary {
  readonly success: boolean;
}

export interface SocialLinkRemovalToolResult {
  readonly success: boolean;
  readonly linkId: string;
  readonly platform: string;
  readonly url: string;
}

export interface ChatAlbumArtCandidate {
  readonly id: string;
  readonly styleId: string;
  readonly styleLabel: string;
  readonly previewUrl: string;
  readonly fullResUrl: string;
}

function isChatAlbumArtCandidate(
  candidate: unknown
): candidate is ChatAlbumArtCandidate {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof (candidate as Record<string, unknown>).id === 'string' &&
    typeof (candidate as Record<string, unknown>).styleId === 'string' &&
    typeof (candidate as Record<string, unknown>).styleLabel === 'string' &&
    typeof (candidate as Record<string, unknown>).previewUrl === 'string' &&
    typeof (candidate as Record<string, unknown>).fullResUrl === 'string'
  );
}

export type ChatAlbumArtToolResult =
  | {
      readonly success: false;
      readonly retryable: boolean;
      readonly error: string;
    }
  | {
      readonly success: true;
      readonly state: 'needs_release_target';
      readonly releaseTitle: string | null;
      readonly artistName: string;
      readonly suggestedReleases: ReadonlyArray<{
        readonly id: string;
        readonly title: string;
      }>;
    }
  | {
      readonly success: true;
      readonly state: 'generated';
      readonly releaseId: string | null;
      readonly releaseTitle: string;
      readonly artistName: string;
      readonly generationId: string;
      readonly hasExistingArtwork: boolean;
      readonly candidates: readonly ChatAlbumArtCandidate[];
    };

export function isChatAlbumArtToolResult(
  result: unknown
): result is ChatAlbumArtToolResult {
  if (typeof result !== 'object' || result === null) {
    return false;
  }

  const candidate = result as Record<string, unknown>;
  if (candidate.success === false) {
    return (
      typeof candidate.retryable === 'boolean' &&
      typeof candidate.error === 'string'
    );
  }

  if (candidate.success !== true || typeof candidate.state !== 'string') {
    return false;
  }

  if (candidate.state === 'needs_release_target') {
    return (
      (candidate.releaseTitle === null ||
        typeof candidate.releaseTitle === 'string') &&
      typeof candidate.artistName === 'string' &&
      Array.isArray(candidate.suggestedReleases) &&
      candidate.suggestedReleases.every(
        release =>
          typeof release === 'object' &&
          release !== null &&
          typeof (release as Record<string, unknown>).id === 'string' &&
          typeof (release as Record<string, unknown>).title === 'string'
      )
    );
  }

  if (candidate.state === 'generated') {
    return (
      (candidate.releaseId === null ||
        typeof candidate.releaseId === 'string') &&
      typeof candidate.releaseTitle === 'string' &&
      typeof candidate.artistName === 'string' &&
      typeof candidate.generationId === 'string' &&
      typeof candidate.hasExistingArtwork === 'boolean' &&
      Array.isArray(candidate.candidates) &&
      candidate.candidates.every(isChatAlbumArtCandidate)
    );
  }

  return false;
}

export type JovieToolPart = ToolUIPart | DynamicToolUIPart;

export function isJovieToolPart(part: unknown): part is JovieToolPart {
  if (
    typeof part !== 'object' ||
    part === null ||
    !('type' in part) ||
    typeof part.type !== 'string'
  ) {
    return false;
  }

  return isToolUIPart(part as UIMessage['parts'][number]);
}

export type MessagePart = UIMessage['parts'][number] & {
  /** Only attached while hydrating authoritative persisted tool records. */
  readonly persistedToolReceipt?: import('@jovie/ui/lib/utils').OperationReceipt;
};

/** Shape of file attachments passed to AI SDK's sendMessage. */
export interface FileUIPart {
  readonly type: 'file';
  readonly mediaType: string;
  readonly url: string;
  readonly filename?: string;
}

/** User-friendly labels for AI tool invocations shown during streaming. */
export const TOOL_LABELS: Record<string, string> = (() => {
  const labels: Record<string, string> = {};
  const registry = CHAT_EVENT_UI_REGISTRY as Record<
    string,
    { readonly label: string; readonly loadingTitle?: string }
  >;

  for (const [toolName, config] of Object.entries(registry)) {
    labels[toolName] = config.loadingTitle ?? config.label;
  }

  return labels;
})();

/** A chat suggestion card with icon, label, and prompt */
export interface ChatSuggestion {
  /** Canonical starter intent, when this suggestion belongs to the starter taxonomy. */
  readonly actionId?: ChatStarterActionId;
  /** Lucide icon name used to render the icon */
  readonly icon: string;
  /** Short label displayed on the card */
  readonly label: string;
  /** The actual prompt sent to chat when clicked */
  readonly prompt: string;
  /** Accent color for the icon background */
  readonly accent: 'blue' | 'green' | 'purple' | 'orange';
  /** Stable analytics vocabulary shared with the primary card. */
  readonly telemetryKey?: string;
}

export interface StarterSuggestionContext {
  readonly latestReleaseTitle: string | null;
  readonly pendingArtistMatches: number;
  readonly pendingLinkSuggestions: number;
  readonly isRecentlyOnboarded: boolean;
  readonly conversationCount: number;
}

/**
 * Default chat-home suggestions. Mirrors the homepage hero pills
 * (`components/homepage/intent.ts`) so the authenticated entrypoint
 * starts from the same mental model ("Plan a release", "Generate pitch",
 * ...) instead of the old task-list-style "Preview profile" / "Change
 * photo" actions — those belong in the profile switcher, not the chat
 * home.
 */
export const DEFAULT_SUGGESTIONS: readonly ChatSuggestion[] =
  CHAT_STARTER_ACTION_ORDER.map(id => starterActionToSuggestion(id));

/**
 * Pitch generation suggestion shown only to paid-plan users.
 * Personalized with latestReleaseTitle when available.
 */
export const PITCH_SUGGESTION: ChatSuggestion = {
  icon: 'Music',
  label: 'Generate Pitch',
  prompt: 'Generate a pitch for my latest release.',
  accent: 'blue',
};

/**
 * Special feedback suggestion shown in both suggestion lists.
 * Sends a real prompt that the AI handles via the submitFeedback tool.
 */
export const FEEDBACK_SUGGESTION: ChatSuggestion = {
  icon: 'MessageSquare',
  label: 'Share Feedback',
  prompt: "I'd like to share some feedback about Jovie.",
  accent: 'orange',
};

export const FIRST_SESSION_SUGGESTIONS: readonly ChatSuggestion[] =
  CHAT_STARTER_ACTION_ORDER.map(id =>
    starterActionToSuggestion(
      id,
      id === 'plan-release'
        ? 'Help me plan my first release.'
        : id === 'generate-album-art'
          ? 'Generate album art for my next release.'
          : undefined
    )
  );
