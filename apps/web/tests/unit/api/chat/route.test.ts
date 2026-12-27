import { createHash } from 'node:crypto';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { MemoryOperatingStore } from '@/lib/ovie/mcp/store';
import { ovieSummerTurnId } from '@/lib/ovie/summer-conversation';
import {
  disableSummerTransport,
  resetSummerTransportRuntime,
} from '@/lib/ovie/summer-transport';
import { PRODCERT_CHAT_HEALTH_CANARY_EMAIL } from '@/lib/synthetic/prodcert-identities';
import { makeAccountContext } from './chat-account-context.fixture';

const hoisted = vi.hoisted(() => ({
  tryHandleAnonymousOnboardingChatMock: vi.fn(),
  getOptionalAuthMock: vi.fn(),
  getFreshAuthMock: vi.fn(),
  assertOviePrivacyUnlockedMock: vi.fn(),
  getSessionContextMock: vi.fn(),
  resolveChatAccountContextMock: vi.fn(),
  checkGatesForUserMock: vi.fn(),
  getAppFlagValueMock: vi.fn(),
  checkAiChatRateLimitForPlanMock: vi.fn(),
  executeChatTurnMock: vi.fn(),
  reserveChatTurnMock: vi.fn(),
  fetchArtistContextMock: vi.fn(),
  markChatTurnTerminalMock: vi.fn(),
  persistTerminalAssistantMessageMock: vi.fn(),
  isAdminMock: vi.fn(),
  getOvieOperatingStoreMock: vi.fn(),
  fetchSummerShadowMock: vi.fn(),
}));
const founderPrincipalHash = createHash('sha256')
  .update('00000000-0000-4000-8000-000000000123')
  .digest('base64url');

vi.mock('@/app/api/chat/onboarding-handler', () => ({
  tryHandleAnonymousOnboardingChat:
    hoisted.tryHandleAnonymousOnboardingChatMock,
}));

vi.mock('@/lib/auth/cached', () => ({
  getOptionalAuth: hoisted.getOptionalAuthMock,
  getFreshAuth: hoisted.getFreshAuthMock,
  getCachedAuth: vi.fn(),
}));

vi.mock('@/lib/ovie/privacy-lock/server', () => ({
  assertOviePrivacyUnlocked: hoisted.assertOviePrivacyUnlockedMock,
}));

vi.mock('@/lib/admin/roles', () => ({
  isAdmin: hoisted.isAdminMock,
}));

vi.mock('@/lib/ovie/summer-shadow-client', () => ({
  fetchSummerShadow: hoisted.fetchSummerShadowMock,
}));

vi.mock('@/lib/ovie/summer-production-pin', () => ({
  resolveSummerEveCallerOrigin: vi.fn(async () => ({
    origin: 'https://summer.jov.ie',
    deploymentId: 'dpl_test',
  })),
}));

vi.mock('@/lib/ovie/mcp/runtime-store', () => ({
  getOvieOperatingStore: hoisted.getOvieOperatingStoreMock,
}));

vi.mock('@/lib/auth/session', () => ({
  getSessionContext: hoisted.getSessionContextMock,
}));

vi.mock('@/lib/chat/account-context', () => ({
  resolveChatAccountContext: hoisted.resolveChatAccountContextMock,
}));

vi.mock('@/lib/flags/server', () => ({
  checkGatesForUser: hoisted.checkGatesForUserMock,
  getAppFlagValue: hoisted.getAppFlagValueMock,
}));

vi.mock('@/lib/chat/album-art-capability', () => ({
  resolveAlbumArtCapability: vi.fn().mockReturnValue({
    availability: 'available',
  }),
  detectAlbumArtGenerationIntent: vi.fn().mockReturnValue(false),
  buildAlbumArtUnavailableAssistantMessage: vi
    .fn()
    .mockReturnValue('album art unavailable'),
}));

vi.mock('@/lib/chat/retouch-capability', () => ({
  resolveRetouchCapability: vi.fn().mockReturnValue({
    availability: 'available',
  }),
  detectRetouchIntent: vi.fn().mockReturnValue(false),
  buildRetouchUnavailableAssistantMessage: vi
    .fn()
    .mockReturnValue('retouch unavailable'),
}));

// Keep createRateLimitHeaders REAL so header assertions verify production
// behavior; only the limiter decision itself is controlled by the test.
vi.mock('@/lib/rate-limit', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>();
  return {
    ...actual,
    checkAiChatRateLimitForPlan: hoisted.checkAiChatRateLimitForPlanMock,
  };
});

vi.mock('@/lib/chat/run', () => ({
  executeChatTurn: hoisted.executeChatTurnMock,
  isClientDisconnect: vi.fn().mockReturnValue(false),
}));

vi.mock('@/lib/chat/turns', () => ({
  reserveChatTurn: hoisted.reserveChatTurnMock,
  markChatTurnStreaming: vi.fn(),
  markChatTurnTerminal: hoisted.markChatTurnTerminalMock,
  persistTerminalAssistantMessage: hoisted.persistTerminalAssistantMessageMock,
  recordChatTurnModel: vi.fn(async () => undefined),
  TURN_IN_PROGRESS_ERROR_CODE: 'TURN_IN_PROGRESS',
}));

vi.mock('@/lib/db', () => ({
  db: {},
}));
// The canary-exemption tests proceed past rate limiting; a missing artist
// context is the shallow stop, so the turn never reaches the model.
vi.mock('@/lib/chat/artist-context.server', () => ({
  fetchArtistContext: hoisted.fetchArtistContextMock,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
}));

vi.mock('@/lib/eval/scorers/online', () => ({
  scheduleOnlineScoring: vi.fn(),
  scheduleTurnOutcomeCheck: vi.fn(),
}));

vi.mock('@/lib/services/album-art/provider-xai', () => ({
  isAlbumArtGatewayConfigured: vi.fn().mockReturnValue(false),
  AlbumArtGatewayUnconfiguredError: class AlbumArtGatewayUnconfiguredError extends Error {},
  buildAlbumArtBackgroundPrompt: vi.fn(),
  generateAlbumArtBackgrounds: vi.fn(),
}));

vi.mock('@/lib/services/retouching/provider-gemini', () => ({
  isRetouchConfigured: vi.fn().mockReturnValue(false),
}));

// The modules below are only reached AFTER the guards under test (rate limit,
// auth, kill switch). Mocking them keeps this suite's transform/import cost
// out of gated CI — their graphs add ~30s of cold transform otherwise.
vi.mock('@/lib/intent-detection', () => ({
  classifyIntent: vi.fn().mockReturnValue({ category: 'unknown' }),
  isDeterministicIntent: vi.fn().mockReturnValue(false),
  routeIntent: vi.fn(),
}));

vi.mock('@/lib/merch/service', () => ({
  createMerchGeneration: vi.fn(),
  optimizeMerchCards: vi.fn(),
  reorderMerchCards: vi.fn(),
  selectMerchDesign: vi.fn(),
  showArtistPayouts: vi.fn(),
  showMerchSales: vi.fn(),
  updateMerchCardDetails: vi.fn(),
  updateMerchCardStatus: vi.fn(),
}));

vi.mock('@/lib/services/pitch', () => ({
  PITCH_GRILL_PROCEDURE: '',
  buildPitchInput: vi.fn(),
  generatePitchDraft: vi.fn(),
  PITCH_PLATFORMS: [],
  PITCH_TARGET_OPTIONS_TEXT: '',
  PITCH_TARGETS: [],
  resolvePitchDestination: vi.fn(),
}));

vi.mock('@/lib/services/insights/lifecycle', () => ({
  getInsightsSummary: vi.fn(),
}));

vi.mock('@/lib/chat/account-tools', () => ({
  createAccountChatTools: vi.fn().mockReturnValue({}),
}));

vi.mock('@/lib/services/canvas/service', () => ({
  buildCanvasMetadata: vi.fn(),
  summarizeCanvasStatus: vi.fn(),
}));

vi.mock('@/lib/services/album-art/render', () => ({
  renderAlbumArtCandidate: vi.fn(),
}));

vi.mock('@/lib/services/album-art/storage', () => ({
  uploadAlbumArtCandidate: vi.fn(),
  uploadAlbumArtManifest: vi.fn(),
}));

vi.mock('@/lib/chat/tools/merch-tools', () => ({
  createMerchSourceTool: vi.fn(),
  createMerchAlternativeTool: vi.fn(),
  createMerchGenerateTool: vi.fn(),
  createMerchPreviewTool: vi.fn(),
  createMerchSelectTool: vi.fn(),
}));

vi.mock('@/lib/chat/tool-events', () => ({
  decodeToolEvents: vi.fn().mockReturnValue([]),
  preparePersistedToolEventsForTurnFinish: vi.fn().mockReturnValue([]),
  resolvePersistedToolEventsForDisplay: vi.fn().mockReturnValue([]),
}));

vi.mock('@/lib/chat/tools/merch-propose', () => ({
  proposeMerchAction: vi.fn(),
}));

vi.mock('@/lib/chat/tools/propose-video-recording', () => ({
  createProposeVideoRecordingTool: vi.fn(),
}));

vi.mock('@/lib/chat/tools/retouch-image', () => ({
  createRetouchImageTool: vi.fn(),
}));

vi.mock('@/lib/ai/artist-bio-writer', () => ({
  buildArtistBioDraft: vi.fn(),
}));

vi.mock('@/lib/ai/tools/import-bio-from-url', () => ({
  createImportBioFromUrlTool: vi.fn(),
}));

vi.mock('@/lib/ai/tools/inspect-press-source', () => ({
  createInspectPressSourceTool: vi.fn(),
}));

vi.mock('@/lib/ai/tools/profile-edit', () => ({
  createProfileEditTool: vi.fn(),
}));

vi.mock('@/lib/ai/tools/voice-promo', () => ({
  createVoicePromoTool: vi.fn(),
}));

vi.mock('@/lib/chat/releases', () => ({
  fetchReleaseCatalogForChat: vi.fn().mockResolvedValue({ releases: [] }),
}));

vi.mock('@/lib/chat/release-writes', () => ({
  updateOwnedReleaseGeneratedPitches: vi.fn(),
  updateOwnedReleaseMetadata: vi.fn(),
}));

vi.mock('@/lib/discography/queries', () => ({
  upsertRelease: vi.fn(),
}));

vi.mock('@/lib/discography/slug', () => ({
  generateUniqueSlug: vi.fn(),
}));

const PROFILE_ID = '550e8400-e29b-41d4-a716-446655440000';

const ARTIST_CONTEXT = {
  displayName: 'Aurora',
  username: 'aurora',
  bio: null,
  genres: [],
  spotifyFollowers: 1,
  spotifyPopularity: 1,
  profileViews: 1,
  hasSocialLinks: false,
  hasMusicLinks: false,
  tippingStats: {
    tipClicks: 0,
    tipsSubmitted: 0,
    totalReceivedCents: 0,
    monthReceivedCents: 0,
  },
};

function chatRequest(body: Record<string, unknown>) {
  return new Request('http://localhost:3000/api/chat', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: JSON.stringify(body),
  });
}

function userMessages(text: string) {
  return [{ id: 'm1', role: 'user', parts: [{ type: 'text', text }] }];
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    messages: [
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
    ],
    profileId: PROFILE_ID,
    ...overrides,
  };
}

describe('POST /api/chat guard wiring', () => {
  let POST: typeof import('@/app/api/chat/route')['POST'];

  // The route's import graph is large; pay the transform cost once here
  // instead of inside each test's 5s default timeout.
  beforeAll(async () => {
    ({ POST } = await import('@/app/api/chat/route'));
  }, 120_000);

  beforeEach(() => {
    // Existing OV tests exercise the Eve conversation; the fast path has its own tests.
    vi.stubEnv('OVIE_SUMMER_FAST_CHAT', '0');
    vi.clearAllMocks();
    vi.stubEnv(
      'OVIE_SUMMER_FOUNDER_APP_USER_ID',
      '00000000-0000-4000-8000-000000000123'
    );
    vi.stubEnv('AI_GATEWAY_API_KEY', 'test-gateway-key');
    vi.stubEnv('VERCEL', '');
    hoisted.tryHandleAnonymousOnboardingChatMock.mockResolvedValue(null);
    hoisted.getOptionalAuthMock.mockResolvedValue({
      userId: '00000000-0000-4000-8000-000000000123',
    });
    hoisted.getFreshAuthMock.mockResolvedValue({
      userId: '00000000-0000-4000-8000-000000000123',
      sessionId: 'session-founder',
    });
    hoisted.assertOviePrivacyUnlockedMock.mockResolvedValue(undefined);
    hoisted.resolveChatAccountContextMock.mockResolvedValue(
      makeAccountContext()
    );
    hoisted.checkGatesForUserMock.mockResolvedValue([false, false]);
    hoisted.getAppFlagValueMock.mockResolvedValue(false);
    hoisted.checkAiChatRateLimitForPlanMock.mockResolvedValue({
      success: true,
      limit: 100,
      remaining: 99,
      reset: new Date(Date.now() + 60_000),
    });
    hoisted.isAdminMock.mockResolvedValue(false);
    hoisted.getOvieOperatingStoreMock.mockReturnValue(
      new MemoryOperatingStore()
    );
  });

  afterEach(() => {
    resetSummerTransportRuntime();
    vi.unstubAllEnvs();
  });

  it('returns 401 for unauthenticated requests without touching billing, rate limits, or the LLM', async () => {
    hoisted.getOptionalAuthMock.mockResolvedValue({ userId: null });

    const response = await POST(chatRequest(validBody()));

    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toBe('Unauthorized');
    expect(body.errorCode).toBe('AUTH_REQUIRED');
    expect(body.requestId).toBeTruthy();
    expect(response.headers.get('x-request-id')).toBe(body.requestId);

    expect(hoisted.resolveChatAccountContextMock).not.toHaveBeenCalled();
    expect(hoisted.checkAiChatRateLimitForPlanMock).not.toHaveBeenCalled();
    expect(hoisted.executeChatTurnMock).not.toHaveBeenCalled();
  });

  it('returns 400 before charging rate-limit quota when neither profileId nor artistContext is provided', async () => {
    const response = await POST(
      chatRequest(validBody({ profileId: undefined }))
    );

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe('Missing profileId or artistContext');

    expect(hoisted.checkAiChatRateLimitForPlanMock).not.toHaveBeenCalled();
    expect(hoisted.executeChatTurnMock).not.toHaveBeenCalled();
  });

  it('passes skipWeeklyQuota for the chat-health canary and never bypasses the limiter (JOV-9625)', async () => {
    hoisted.resolveChatAccountContextMock.mockResolvedValue(
      makeAccountContext({ email: PRODCERT_CHAT_HEALTH_CANARY_EMAIL })
    );
    hoisted.checkAiChatRateLimitForPlanMock.mockResolvedValue({
      success: true,
      limit: 30,
      remaining: 29,
      reset: new Date(Date.now() + 60_000),
    });

    const response = await POST(chatRequest(validBody()));

    // The limiter IS still consulted — the route never returns a literal
    // success without it — and the weekly-only skip is requested for the
    // canary identity. The skip's semantics (weekly never charged, burst
    // still enforced) are pinned in tests/unit/lib/rate-limit/limiters.test.ts.
    expect(hoisted.checkAiChatRateLimitForPlanMock).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000123',
      'pro',
      { skipWeeklyQuota: true }
    );
    // The turn proceeds past rate limiting (the denied profile access below
    // is the shallow stop; the response is never the rate-limit rejection).
    expect(response.status).not.toBe(429);
    const body = await response.json().catch(() => null);
    expect(body?.errorCode).not.toBe('RATE_LIMITED');
  });

  it('skips the weekly quota for the returning canary so synthetic checks cannot lock it out (JOV-9625)', async () => {
    hoisted.resolveChatAccountContextMock.mockResolvedValue(
      makeAccountContext({ email: 'browse-ready+clerk_test@jov.ie' })
    );
    hoisted.checkAiChatRateLimitForPlanMock.mockResolvedValue({
      success: true,
      limit: 30,
      remaining: 29,
      reset: new Date(Date.now() + 60_000),
    });

    await POST(chatRequest(validBody()));

    // Both fixed certification canaries skip the weekly quota (the
    // golden-path first-use step was blocked by a spent 15/15); the burst
    // limiter still applies. This reverses the #23703 metering decision.
    expect(hoisted.checkAiChatRateLimitForPlanMock).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000123',
      'pro',
      { skipWeeklyQuota: true }
    );
  });

  it('does not request the weekly skip for a non-canary identity (JOV-9625)', async () => {
    hoisted.resolveChatAccountContextMock.mockResolvedValue(
      makeAccountContext({ email: 'artist@example.com' })
    );
    hoisted.checkAiChatRateLimitForPlanMock.mockResolvedValue({
      success: true,
      limit: 30,
      remaining: 29,
      reset: new Date(Date.now() + 60_000),
    });

    await POST(chatRequest(validBody()));

    expect(hoisted.checkAiChatRateLimitForPlanMock).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000123',
      'pro',
      { skipWeeklyQuota: false }
    );
  });

  it.each([
    ['artist@example.com', 1],
    [PRODCERT_CHAT_HEALTH_CANARY_EMAIL, 0],
  ])(
    'gives %s back %i weekly message when the AI refuses before a reply',
    async (email, times) => {
      const { aiChatWeeklyPlanAwareLimiter } = await import(
        '@/lib/rate-limit/limiters'
      );
      const refund = vi
        .spyOn(aiChatWeeklyPlanAwareLimiter, 'refund')
        .mockResolvedValue(true);
      hoisted.resolveChatAccountContextMock.mockResolvedValue(
        makeAccountContext({ email })
      );
      const refusal = Object.assign(new Error('Project budget exceeded.'), {
        name: 'GatewayBudgetExceededError',
      });
      hoisted.executeChatTurnMock.mockImplementation(async input => {
        await input.onStreamError(refusal, { replyStarted: false });
        return {
          streamResult: { toUIMessageStreamResponse: () => new Response() },
        };
      });

      await POST(
        chatRequest(
          validBody({ profileId: undefined, artistContext: ARTIST_CONTEXT })
        )
      );

      expect(hoisted.executeChatTurnMock).toHaveBeenCalledTimes(1);
      expect(refund).toHaveBeenCalledTimes(times);
      refund.mockRestore();
    }
  );

  it('keeps Spotify artist and release metrics out of the bio tool', async () => {
    const { fetchReleaseCatalogForChat } = await import('@/lib/chat/releases');
    const { buildArtistBioDraft } = await import('@/lib/ai/artist-bio-writer');
    vi.mocked(buildArtistBioDraft).mockImplementationOnce(
      (
        await vi.importActual<typeof import('@/lib/ai/artist-bio-writer')>(
          '@/lib/ai/artist-bio-writer'
        )
      ).buildArtistBioDraft
    );
    vi.mocked(fetchReleaseCatalogForChat).mockResolvedValueOnce({
      status: 'ok',
      total: 1,
      releases: [
        {
          id: 'release',
          title: 'Synthetic Sunrise',
          releaseType: 'single',
          releaseDate: null,
          artworkUrl: null,
          spotifyPopularity: 87,
          totalTracks: 1,
          canvasStatus: 'not_set',
          metadata: null,
        },
      ],
    });
    hoisted.getSessionContextMock.mockResolvedValueOnce({
      user: { id: 'u' },
      profile: { id: PROFILE_ID },
    });
    hoisted.fetchArtistContextMock.mockResolvedValueOnce({
      ...ARTIST_CONTEXT,
      displayName: 'Synthetic Orchard',
      spotifyFollowers: 7_654_321,
      spotifyPopularity: 93,
    });
    hoisted.executeChatTurnMock.mockResolvedValueOnce({
      streamResult: { toUIMessageStreamResponse: () => new Response() },
    });
    await POST(
      chatRequest(validBody({ messages: userMessages('Write my bio') }))
    );
    const { tools } = hoisted.executeChatTurnMock.mock.calls[0][0];
    const result = await tools.writeWorldClassBio.execute({});
    expect(result).toMatchObject({
      success: true,
      releaseContext: [{ title: 'Synthetic Sunrise' }],
    });
    expect(
      JSON.stringify([vi.mocked(buildArtistBioDraft).mock.calls, result])
    ).not.toMatch(
      /spotifyFollowers|spotifyPopularity|7,?654,?321|\b(?:93|87)\b/
    );
  });

  it('answers a bare "yes" with the saved question in front of it', async () => {
    const session = { user: { id: 'u' }, profile: { id: PROFILE_ID } };
    hoisted.getSessionContextMock.mockResolvedValueOnce(session);
    hoisted.fetchArtistContextMock.mockResolvedValueOnce(ARTIST_CONTEXT);
    hoisted.reserveChatTurnMock.mockResolvedValueOnce({
      outcome: 'reserved',
      conversationId: 'c',
      turn: { id: 't' },
      earlierTurns: [{ ...userMessages('Plan it?')[0], role: 'assistant' }],
    });
    hoisted.executeChatTurnMock.mockResolvedValueOnce({
      streamResult: { toUIMessageStreamResponse: () => new Response() },
    });
    const sent = { clientTurnId: 'turn-0002', messages: userMessages('yes') };
    await POST(chatRequest(validBody({ conversationId: 'c', ...sent })));
    expect(hoisted.executeChatTurnMock.mock.calls[0]?.[0]).toMatchObject({
      uiMessages: [{ role: 'assistant' }, { role: 'user' }],
    });
  });

  it('returns 429 with Retry-After and rate-limit headers when the plan-aware limiter is exhausted, without dispatching the LLM', async () => {
    const reset = new Date(Date.now() + 60_000);
    hoisted.checkAiChatRateLimitForPlanMock.mockResolvedValue({
      success: false,
      limit: 100,
      remaining: 0,
      reset,
      reason: 'Daily chat limit reached',
    });

    const response = await POST(chatRequest(validBody()));

    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body.errorCode).toBe('RATE_LIMITED');
    expect(body.message).toBe('Daily chat limit reached');
    expect(body.retryAfter).toBeGreaterThan(0);
    expect(body.retryAfter).toBeLessThanOrEqual(60);

    // Headers come from the REAL createRateLimitHeaders — verifies the
    // route forwards the limiter result into production header shape.
    const retryAfterHeader = Number(response.headers.get('Retry-After'));
    expect(retryAfterHeader).toBeGreaterThan(0);
    expect(retryAfterHeader).toBeLessThanOrEqual(60);
    expect(response.headers.get('X-RateLimit-Limit')).toBe('100');
    expect(response.headers.get('X-RateLimit-Remaining')).toBe('0');

    // Wiring: the limiter must be consulted with the canonical userId + plan
    // from the entitlement resolver, not values from the request body.
    expect(hoisted.checkAiChatRateLimitForPlanMock).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000123',
      'pro',
      { skipWeeklyQuota: false }
    );
    expect(hoisted.executeChatTurnMock).not.toHaveBeenCalled();
    expect(hoisted.reserveChatTurnMock).not.toHaveBeenCalled();
  });

  it('overrides the 429 message when billing verification is unavailable', async () => {
    hoisted.resolveChatAccountContextMock.mockResolvedValue(
      makeAccountContext({ billingVerification: 'unavailable' })
    );
    hoisted.checkAiChatRateLimitForPlanMock.mockResolvedValue({
      success: false,
      limit: 100,
      remaining: 0,
      reset: new Date(Date.now() + 60_000),
      reason: 'Daily chat limit reached',
    });

    const response = await POST(chatRequest(validBody()));

    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body.errorCode).toBe('RATE_LIMITED');
    // The billing-degraded branch replaces the limiter reason with the
    // billing-specific guidance message.
    expect(body.message).not.toBe('Daily chat limit reached');
    expect(body.message).toMatch(/billing/i);
    expect(hoisted.checkAiChatRateLimitForPlanMock).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000123',
      'free',
      { skipWeeklyQuota: false }
    );
  });

  it('returns 503 with CHAT_DISABLED when the kill switch gate is on, before rate limiting', async () => {
    hoisted.checkGatesForUserMock.mockResolvedValue([true, false]);

    const response = await POST(chatRequest(validBody()));

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.errorCode).toBe('CHAT_DISABLED');

    expect(hoisted.checkGatesForUserMock).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000123',
      [
        { key: 'ai_chat_disabled', defaultValue: false },
        { key: 'ai_chat_force_light', defaultValue: false },
      ]
    );
    expect(hoisted.checkAiChatRateLimitForPlanMock).not.toHaveBeenCalled();
    expect(hoisted.executeChatTurnMock).not.toHaveBeenCalled();
  });

  it('refuses OV chat without admin before Eve intake or artist Jovie generation', async () => {
    const response = await POST(chatRequest(validBody({ chatMode: 'ov' })));

    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.error).toBe('Admin role required for OV chat mode');
    expect(hoisted.fetchSummerShadowMock).not.toHaveBeenCalled();
    expect(hoisted.executeChatTurnMock).not.toHaveBeenCalled();
    expect(hoisted.checkAiChatRateLimitForPlanMock).not.toHaveBeenCalled();
  });

  it.each(['locked', 'storage unavailable'])(
    'denies an admin OV turn before effects when privacy is %s',
    async reason => {
      hoisted.isAdminMock.mockResolvedValue(true);
      hoisted.assertOviePrivacyUnlockedMock.mockRejectedValue(
        new Error(reason)
      );

      const response = await POST(
        chatRequest(
          validBody({ chatMode: 'ov', clientTurnId: 'privacy-denied-turn' })
        )
      );

      expect(response.status).toBe(403);
      expect(hoisted.assertOviePrivacyUnlockedMock).toHaveBeenCalledWith({
        userId: '00000000-0000-4000-8000-000000000123',
        sessionId: 'session-founder',
      });
      expect(hoisted.fetchSummerShadowMock).not.toHaveBeenCalled();
      expect(hoisted.executeChatTurnMock).not.toHaveBeenCalled();
      expect(hoisted.reserveChatTurnMock).not.toHaveBeenCalled();
      expect(hoisted.getOvieOperatingStoreMock).not.toHaveBeenCalled();
    }
  );

  it.each([
    { userId: 'another-user', sessionId: 'session-other' },
    { userId: '00000000-0000-4000-8000-000000000123', sessionId: null },
  ])(
    'rejects an OV turn with invalid fresh identity %j before effects',
    async auth => {
      hoisted.isAdminMock.mockResolvedValue(true);
      hoisted.getFreshAuthMock.mockResolvedValue(auth);

      expect(
        (
          await POST(
            chatRequest(
              validBody({ chatMode: 'ov', clientTurnId: 'privacy-denied-turn' })
            )
          )
        ).status
      ).toBe(403);
      expect(hoisted.assertOviePrivacyUnlockedMock).not.toHaveBeenCalled();
      expect(hoisted.fetchSummerShadowMock).not.toHaveBeenCalled();
      expect(hoisted.executeChatTurnMock).not.toHaveBeenCalled();
      expect(hoisted.reserveChatTurnMock).not.toHaveBeenCalled();
      expect(hoisted.getOvieOperatingStoreMock).not.toHaveBeenCalled();
    }
  );

  it('transports entitled OV turns to Summer without artist Jovie generation or Ovie self-id', async () => {
    hoisted.isAdminMock.mockResolvedValue(true);
    disableSummerTransport();

    const response = await POST(
      chatRequest(
        validBody({
          chatMode: 'ov',
          messages: userMessages('research eval dogfood'),
        })
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('x-ovie-door')).toBe('1');
    expect(response.headers.get('x-ovie-summer-state')).toBe('unavailable');
    expect(response.headers.get('x-ovie-summer-speaker')).toBeNull();
    expect(response.headers.get('x-ovie-m1')).toBe('not-passed');
    const body = await response.text();
    expect(body).toMatch(/unavailable/i);
    expect(body.toLowerCase()).not.toMatch(/i am ovie/);
    expect(hoisted.executeChatTurnMock).not.toHaveBeenCalled();
    expect(hoisted.checkAiChatRateLimitForPlanMock).not.toHaveBeenCalled();
  });

  it('returns the Summer unavailable state without an artist profile when transport is disabled', async () => {
    hoisted.isAdminMock.mockResolvedValue(true);
    disableSummerTransport();

    const response = await POST(
      chatRequest(validBody({ chatMode: 'ov', profileId: undefined }))
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('x-ovie-summer-state')).toBe('unavailable');
    expect(await response.text()).toMatch(/unavailable/i);
    expect(hoisted.fetchSummerShadowMock).not.toHaveBeenCalled();
  });

  it('streams bound current Summer on OV turns without artist Jovie generation', async () => {
    hoisted.isAdminMock.mockResolvedValue(true);
    hoisted.fetchSummerShadowMock
      .mockResolvedValueOnce(
        Response.json(
          { ok: true },
          {
            status: 202,
            headers: { 'x-jovie-eve-deployment-id': 'dpl_test' },
          }
        )
      )
      .mockResolvedValueOnce(
        Response.json(
          {
            ok: true,
            result: {
              eventId: ovieSummerTurnId({
                conversationId: 'summer-session:current',
                clientTurnId: 'ov-turn-1',
              }),
              conversationId: 'summer-session-current',
              principalHash: founderPrincipalHash,
              deploymentId: 'dpl_test',
              sessionId: 'ses_current',
              turnId: 'turn_1',
              responseText: 'Summer current session.',
              status: 'completed',
              nextStartIndex: 3,
              model: 'zai/glm-5.3-flash',
            },
          },
          { headers: { 'x-jovie-eve-deployment-id': 'dpl_test' } }
        )
      );

    const response = await POST(
      chatRequest(
        validBody({
          chatMode: 'ov',
          profileId: undefined,
          clientTurnId: 'ov-turn-1',
          messages: userMessages('status of the kanban'),
        })
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('x-ovie-door')).toBe('1');
    expect(response.headers.get('x-ovie-summer-state')).toBe('fresh');
    expect(response.headers.get('x-ovie-summer-speaker')).toBe('summer');
    expect(response.headers.get('x-ovie-summer-session')).toBe(
      'summer-session:current'
    );
    const body = await response.text();
    expect(body).toContain('Summer current session.');
    expect(body.toLowerCase()).not.toMatch(/i am ovie/);
    expect(hoisted.executeChatTurnMock).not.toHaveBeenCalled();
    expect(hoisted.reserveChatTurnMock).not.toHaveBeenCalled();
    expect(hoisted.fetchSummerShadowMock).toHaveBeenCalledTimes(2);
    // First-token path: no artist-only context, flags or preflights for OV.
    expect(hoisted.resolveChatAccountContextMock).not.toHaveBeenCalled();
    expect(hoisted.getAppFlagValueMock).not.toHaveBeenCalled();
    const serverTiming = response.headers.get('server-timing') ?? '';
    expect(serverTiming).toMatch(/auth;dur=\d/);
    expect(serverTiming).toMatch(/preflight;dur=\d/);
  });

  it('rejects OV turns without a stable client turn id before Eve dispatch', async () => {
    hoisted.isAdminMock.mockResolvedValue(true);

    const response = await POST(
      chatRequest(
        validBody({
          chatMode: 'ov',
          messages: userMessages('status of the kanban'),
        })
      )
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: 'clientTurnId is required for live OV chat',
    });
    expect(hoisted.fetchSummerShadowMock).not.toHaveBeenCalled();
    expect(hoisted.executeChatTurnMock).not.toHaveBeenCalled();
  });

  it('rejects a non-founder admin before the live Eve request', async () => {
    hoisted.isAdminMock.mockResolvedValue(true);
    vi.stubEnv(
      'OVIE_SUMMER_FOUNDER_APP_USER_ID',
      '00000000-0000-4000-8000-000000000999'
    );

    const response = await POST(
      chatRequest(
        validBody({
          chatMode: 'ov',
          clientTurnId: 'ov-turn-not-founder',
          messages: userMessages('private founder status'),
        })
      )
    );

    expect(response.status).toBe(403);
    // The operator sees a plain sentence, not the generic chat fallback.
    expect(await response.json()).toMatchObject({
      error: 'Founder Summer access required',
      errorCode: 'SUMMER_FOUNDER_ACCESS_REQUIRED',
      message: "This account isn't Summer's founder account.",
    });
    expect(hoisted.fetchSummerShadowMock).not.toHaveBeenCalled();
    expect(hoisted.getOvieOperatingStoreMock).not.toHaveBeenCalled();
  });

  it('fails closed when the founder identity binding is unconfigured', async () => {
    hoisted.isAdminMock.mockResolvedValue(true);
    vi.stubEnv('OVIE_SUMMER_FOUNDER_APP_USER_ID', '');

    const response = await POST(
      chatRequest(
        validBody({
          chatMode: 'ov',
          clientTurnId: 'ov-turn-unconfigured',
          messages: userMessages('private founder status'),
        })
      )
    );

    expect(response.status).toBe(503);
    // The operator sees a plain sentence, not the generic chat fallback.
    const body = await response.json();
    expect(body).toMatchObject({
      error: 'Founder Summer identity is not configured',
      errorCode: 'SUMMER_FOUNDER_IDENTITY_UNCONFIGURED',
      message: "Summer isn't connected on this environment yet.",
    });
    expect(typeof body.requestId).toBe('string');
    expect(hoisted.fetchSummerShadowMock).not.toHaveBeenCalled();
  });
});
