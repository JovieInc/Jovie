import type { CodeFlagName } from './code-flags';

/**
 * What a code flag is waiting on, or what it delivers once live.
 *
 * A prose comment is not data: the home status register needs the condition as
 * a value it can render and a test can assert on. Every entry is exhaustive over
 * `CODE_FLAGS` (`satisfies Record<CodeFlagName, …>`), so a new flag fails
 * typecheck until its condition is recorded here (JOV-17144 home flags panel).
 *
 * `waitingOn` is `null` when no condition is recorded. Never invent one to fill
 * a row: the register says "no condition recorded" instead, because a status
 * panel that guesses is worse than no panel.
 */
export interface CodeFlagCondition {
  /** One line naming the capability, in product words. */
  readonly capability: string;
  /** One line describing what is true for users once the flag is live. */
  readonly live: string;
  /** The single condition gating go-live, or `null` when none is recorded. */
  readonly waitingOn: string | null;
  /**
   * Which stored value counts as live. `'off'` marks a kill switch whose
   * resting state is the shipped capability (`PUBLIC_SIGNUP_CLOSED`).
   */
  readonly liveWhen: 'on' | 'off';
}

export const CODE_FLAG_CONDITIONS = {
  CHATGPT_APP_DIRECTORY_MCP: {
    capability: 'ChatGPT app-directory MCP',
    live: 'Anonymous public-artist MCP tools are served at /api/chatgpt/mcp.',
    waitingOn:
      'A live app-directory connector: the route 404s until this flag opens it.',
    liveWhen: 'on',
  },
  CLAIM_LEGACY_PROOF_SWEEP: {
    capability: 'Legacy claim proof sweep',
    live: 'A daily sweep stamps the proof nudge on claims older than thirty days and reopens them as proof-only requests.',
    waitingOn:
      'A deliberate, observable first run that takes 50k+ pages private.',
    liveWhen: 'on',
  },
  INVESTOR_PORTAL_YC_DECK: {
    capability: 'Fundraising YC section order',
    live: 'The fundraising brief reorders its existing sentences and shows only sourced traction stats.',
    waitingOn: 'Tim approving the narrative in Pen.',
    liveWhen: 'on',
  },
  IN_HOUSE_RESOLVER: {
    capability: 'In-house cross-DSP resolver',
    live: 'Legacy release and provider-link reads resolve through the in-house ladder before MusicFetch.',
    waitingOn: 'The two resolver family flags soaking independently.',
    liveWhen: 'on',
  },
  MARKETING_GENERIC_CREATOR_NAV: {
    capability: 'Generic creator marketing labels',
    live: 'Audience wording and the /smart-links hero, with a release as the worked example.',
    waitingOn:
      'A decision to revert to the Music footer and music smart-link headline.',
    liveWhen: 'on',
  },
  MEMORY_STUDIO_SESSION_V0: {
    capability: 'Studio-session memory loop',
    live: 'Creator tag photo resolves to a person and context, then a studio session and an approval-gated opportunity.',
    waitingOn: null,
    liveWhen: 'on',
  },
  MUSICFETCH_FALLBACK: {
    capability: 'MusicFetch vendor-off switch',
    live: 'Vendor-backed resolution stops without reverting a deployment.',
    waitingOn:
      'Both resolver family flags explicitly enabled; until then it only arms a rollback.',
    liveWhen: 'on',
  },
  MUSIC_RESOLVER_PROVIDER_LINKS: {
    capability: 'Provider-link resolver cutover',
    live: 'Provider-link reads use the in-house resolver family.',
    waitingOn: null,
    liveWhen: 'on',
  },
  MUSIC_RESOLVER_RELEASE_FACTS: {
    capability: 'Release-facts resolver cutover',
    live: 'Release-fact reads use the in-house resolver family.',
    waitingOn: null,
    liveWhen: 'on',
  },
  ONBOARDING_VALUE_BEFORE_PAYWALL: {
    capability: 'Value before paywall',
    live: 'The onboarding preview shows the matched artist’s real Spotify catalog before the price.',
    waitingOn:
      'A decision to kill the preview and charge before showing value.',
    liveWhen: 'on',
  },
  OVIE_MCP_DYNAMIC_CLIENT_REGISTRATION: {
    capability: 'Ovie MCP dynamic client registration',
    live: 'OAuth discovery advertises registration_endpoint and /oauth2/register accepts the shared MCP redirect allowlist.',
    waitingOn:
      'A decision to open unauthenticated registration to the shared MCP redirect allowlist.',
    liveWhen: 'on',
  },
  PUBLIC_SIGNUP_CLOSED: {
    capability: 'Public signup kill switch',
    live: 'Signup is open: /signup and anonymous /start render the sign-up surfaces directly.',
    waitingOn:
      'A decision to close public signup and send visitors back to the waitlist role form.',
    liveWhen: 'off',
  },
  SOCIAL_HTML_ISOLATED_PROVIDER: {
    capability: 'Isolated social HTML provider',
    live: 'Social-network HTML is fetched through an isolated provider instead of Jovie server IPs.',
    waitingOn:
      'An isolated provider existing; the path fails closed until one does.',
    liveWhen: 'on',
  },
  STRIPE_TEST_PRICE_CONFIGURED: {
    capability: 'Golden Path Stripe test price',
    live: 'Golden Path resolves the test-mode price and the price check passes.',
    waitingOn:
      'The GitHub secret STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY carrying the active test price.',
    liveWhen: 'on',
  },
  YOUTUBE_THUMBNAILS_PASTE_GENERATE: {
    capability: 'Paste-channel thumbnail redo',
    live: 'Paste-channel thumbnails can be regenerated, spending model budget.',
    waitingOn: 'Tim certifying the redo output (cert-sla-v1).',
    liveWhen: 'on',
  },
} as const satisfies Record<CodeFlagName, CodeFlagCondition>;
