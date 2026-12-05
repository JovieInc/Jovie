import type { UIMessage } from 'ai';
import type { StartEntryHandoff } from '@/lib/onboarding/start-entry-handoff';
import type { StartEntryProfile } from '@/lib/onboarding/start-entry-profile';

/** App-shell frame for the anonymous onboarding chat + Turnstile token. */
export interface OnboardingShellProps {
  readonly initialMessages?: UIMessage[];
  readonly conversationId?: string | null;
  readonly resumeOwnedConversation?: boolean;
  readonly onRestart?: () => void;
  readonly onLogout?: () => void;
  readonly actionPending?: boolean;
  readonly controlsDisabled?: boolean;
  readonly actionError?: string | null;
  readonly onBusyChange?: (busy: boolean) => void;
  /** Whether the server resolved a verified account for this request. */
  readonly isSignedIn?: boolean;
  /** A durable pending request can be reviewed without claiming it again. */
  readonly hasSavedWaitlistRequest?: boolean;
  /** First 8 chars of the session id. Debug breadcrumb only — not sensitive. */
  readonly sessionLabel: string;
  /** ID for a homepage-captured starter prompt stored in localStorage. */
  readonly intentId?: string;
  /** Validated URL-provided context for an automatic first message. */
  readonly starterHandoff?: StartEntryHandoff | null;
  /** Render the legacy challenge only when the server requires it. */
  readonly requiresTurnstile?: boolean;
  /**
   * Server-resolved synthetic principal passage (JOV-7697): mount the
   * Cloudflare test sitekey. Never derived from client input.
   */
  readonly turnstileTestMode?: boolean;
  /** The real page behind `?handle=`, shown before the visitor types. */
  readonly entryProfile?: StartEntryProfile | null;
}
