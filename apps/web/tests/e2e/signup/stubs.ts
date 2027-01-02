import type { Page } from '@playwright/test';
export const artist = {
  id: 'lumenvale0000000000001',
  name: 'Lumen Vale',
  url: 'https://open.spotify.com/artist/lumenvale0000000000001',
  followers: 5200,
  popularity: 40,
  genres: [],
  imageUrl: null,
};
export const handle = 'lumensound';
type Tool = [string, Record<string, unknown>];
function answer(tools: Tool[], text = '') {
  const id = crypto.randomUUID();
  const parts = tools.map(([toolName, output]) => ({
    type: 'tool-' + toolName,
    toolCallId: crypto.randomUUID(),
    input: {},
    state: 'output-available',
    output,
  }));
  const chunks = [
    { type: 'start', messageId: id },
    { type: 'start-step' },
    ...parts.flatMap(({ type, toolCallId, input, output }) => [
      {
        type: 'tool-input-available',
        toolName: type.slice(5),
        toolCallId,
        input,
      },
      { type: 'tool-output-available', toolCallId, output },
    ]),
    { type: 'finish-step' },
    { type: 'finish', finishReason: 'stop' },
  ];
  return {
    message: {
      id,
      role: 'assistant',
      parts: text ? [{ type: 'text', text }, ...parts] : parts,
    },
    body:
      chunks.map(chunk => 'data: ' + JSON.stringify(chunk) + '\n\n').join('') +
      'data: [DONE]\n\n',
  };
}

export async function services(
  page: Page,
  scenario = 'email',
  project = 'desktop'
) {
  let signed = scenario === 'owned';
  let messages: {
    metadata?: { handle?: string; spotifyArtistId?: string };
    role: string;
    id: string;
    parts: unknown[];
  }[] = [];
  let restored = false;
  const errors: string[] = [];
  const visits: string[] = [];
  const choices: { artist?: string; handle?: string } = {};
  if (signed)
    messages = [
      {
        id: 'pick',
        role: 'user',
        parts: [{ type: 'text', text: artist.name }],
        metadata: { spotifyArtistId: artist.id },
      },
      answer(
        [
          [
            'confirmSpotifyArtist',
            {
              action: 'spotify_artist_confirmed',
              artist,
              spotifyArtistId: artist.id,
            },
          ],
        ],
        'This artist already has a Jovie profile.'
      ).message,
    ];
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', async route => {
    const req = route.request();
    const { pathname, origin, searchParams } = new URL(req.url());
    if (origin !== 'http://127.0.0.1:4178') return route.abort();
    // Serve the demo artwork from disk so a broken-image fallback doesn't
    // replace the release cover after the live page paints.
    if (req.resourceType() === 'image') {
      const asset =
        pathname === '/_next/image' ? searchParams.get('url') : pathname;
      if (
        asset === '/img/demo-artists/ivo-lindqvist/white-building.webp' ||
        asset === '/img/demo-artists/ivo-lindqvist/night-ferry.webp'
      )
        return route.fulfill({
          path: 'public' + asset,
          contentType: 'image/webp',
        });
    }
    if (req.isNavigationRequest()) {
      visits.push(pathname);
      if (visits.length > 6) {
        errors.push('Loop: ' + visits.join(' → '));
        return route.abort();
      }
      return route.continue();
    }
    if (pathname.startsWith('/signup.')) return route.continue();
    const json = (value: unknown) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(value),
      });
    switch (pathname) {
      case '/api/auth/get-session':
        return json(
          signed
            ? {
                user: {
                  id: 'lumen',
                  email: 'lumen@example.test',
                  name: artist.name,
                  emailVerified: true,
                },
                session: { id: 's1', userId: 'lumen' },
              }
            : null
        );
      case '/api/auth/sign-in/email-otp':
        signed = true;
        return json({ user: { id: 'lumen' } });
      case '/api/auth/sign-in/social': {
        const { provider, newUserCallbackURL } = req.postDataJSON();
        if (
          provider !== (project === 'instagram' ? 'apple' : 'google') ||
          newUserCallbackURL !== '/start'
        )
          errors.push('Wrong social callback');
        signed = true;
        return json({ redirect: true, url: newUserCallbackURL });
      }
      case '/api/onboarding/conversation':
        if (signed && scenario === 'social') {
          restored = true;
          choices.artist = messages.findLast(
            turn => turn.metadata?.spotifyArtistId
          )?.metadata?.spotifyArtistId;
          choices.handle = messages.findLast(
            turn => turn.metadata?.handle
          )?.metadata?.handle;
        }
        return json({
          identityId: signed ? 'lumen' : null,
          messages,
          conversationId: messages.length ? 'session' : null,
          owned: scenario === 'owned',
        });
      case '/api/onboarding/claim':
        if (scenario === 'social' && !restored)
          errors.push('Missing social restore');
        if (
          !signed ||
          !(await page.context().cookies()).some(
            cookie =>
              cookie.name === 'jovie_onboarding_session' &&
              cookie.value === 'signup'
          )
        )
          errors.push('Lost onboarding session');
        if (scenario === 'hold')
          return json({
            claimed: 1,
            waitlist: {
              entryId: 'entry',
              status: 'waitlisted',
              outcome: 'pending',
            },
          });
        return json({ claimed: 1, readyForCheckout: true });
      case '/api/spotify/search':
        return json([artist]);
      case '/api/handle/check':
        return json({ available: true, reason: 'available' });
      case '/api/chat': {
        const turns = req.postDataJSON().messages;
        const meta = turns.at(-1).metadata;
        if (meta?.spotifyArtistId) choices.artist = meta.spotifyArtistId;
        if (meta?.handle) choices.handle = meta.handle;
        const response = meta?.spotifyArtistId
          ? answer([
              [
                'confirmSpotifyArtist',
                {
                  action: 'spotify_artist_confirmed',
                  artist,
                  spotifyArtistId: artist.id,
                },
              ],
              ['checkHandle', { action: 'check_handle', handle: 'lumenvale' }],
            ])
          : meta?.onboardingEvent === 'handle_confirmed'
            ? answer([
                [
                  'checkHandle',
                  { action: 'handle_confirmed', handle: meta.handle },
                ],
                [
                  'proposeNextStep',
                  {
                    action: 'propose_next_step',
                    claimHandle: meta.handle,
                    decision: {
                      kind: 'instant_access',
                      score: 1,
                      rationale: 'eligible',
                    },
                  },
                ],
              ])
            : answer([
                [
                  'searchSpotifyArtist',
                  { action: 'open_artist_picker', query: null },
                ],
              ]);
        messages = [...turns, response.message];
        return route.fulfill({
          headers: {
            'set-cookie':
              'jovie_onboarding_session=signup; Path=/; HttpOnly; SameSite=Lax',
          },
          contentType: 'text/event-stream',
          body: response.body,
        });
      }
      case '/api/stripe/checkout': {
        const { returnTo, humanConfirmed, source, priceId } =
          req.postDataJSON();
        if (
          returnTo !== '/start?resume=profile-ready' ||
          !humanConfirmed ||
          source !== 'onboarding' ||
          priceId !== 'price_fixture'
        )
          errors.push('Wrong checkout request');
        return json({
          url: new URL(
            '/billing/success?session_id=cs_test_signup&plan_id=pro&source=onboarding',
            req.url()
          ).href,
        });
      }
      case '/api/billing/checkout-session':
        if (searchParams.get('session_id') !== 'cs_test_signup')
          errors.push('Wrong payment');
        return json({
          status: 'confirmed',
          paymentStatus: 'paid',
          plan: 'pro',
          profileLive: true,
        });
      case '/api/auth/email-otp/send-verification-otp':
      case '/api/journey/step':
      case '/api/billing/status':
        return json({});
      default:
        if (pathname.startsWith('/api/')) errors.push(pathname);
        return route.abort();
    }
  });
  return { errors, visits, choices };
}
