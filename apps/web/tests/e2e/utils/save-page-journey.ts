import { expect, type Page } from '@playwright/test';
export const artist = {
  id: '0123456789abcdefghijkl',
  name: 'Ivo Lindqvist',
  url: 'https://open.spotify.com/artist/0123456789abcdefghijkl',
  followers: 12300,
  popularity: 48,
  genres: [],
};
export const email = 'nora@example.com';

export async function expectSingleDigits(page: Page, digits: string) {
  const boxes = page.locator('fieldset > div');
  await expect(boxes.locator('span.absolute')).toHaveText([...digits]);
  const inputs = boxes.locator('input');
  await expect(inputs).toHaveCount(6);
  for (const field of await inputs.all())
    await expect(field).toHaveCSS('opacity', '0');
}

export async function mockJourney(
  page: Page,
  matched: boolean,
  held = !matched
) {
  const handle = matched ? 'ivolindqvist' : 'noravale';
  const kind = matched ? 'instant_access' : 'waitlist';
  const events: string[] = [];
  const user = {
    id: 'test-nora',
    name: 'Nora Vale',
    email,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  let signedIn = false;
  let claimCount = 0;
  let authenticated = 0;
  const messages: unknown[] = [];
  await page.route('**/api/spotify/search**', route =>
    route.fulfill({
      json: matched ? [artist] : [{ ...artist, name: 'Nora Vane' }],
    })
  );
  await page.route('**/api/handle/check**', route =>
    route.fulfill({
      json: {
        handle:
          new URL(route.request().url()).searchParams.get('handle') ?? handle,
        available: true,
      },
    })
  );
  await page.route('**/api/chat', route => {
    const turn = route.request().postDataJSON().messages.at(-1);
    const confirmed = turn.metadata.onboardingEvent === 'handle_confirmed';
    const address = confirmed ? turn.metadata.handle : handle;
    if (!confirmed && !matched)
      expect(turn.metadata.scratchName).toBe('Nora Vale');
    const tools: [string, Record<string, unknown>][] = confirmed
      ? [
          ['checkHandle', { action: 'handle_confirmed', handle: address }],
          [
            'proposeNextStep',
            {
              action: 'propose_next_step',
              claimHandle: address,
              decision: {
                kind,
                goldenPathHold: !held
                  ? undefined
                  : 'hold_golden_path_not_green',
                rationale: 'fixture',
                score: matched ? 80 : 0,
              },
            },
          ],
        ]
      : [
          matched
            ? [
                'confirmSpotifyArtist',
                {
                  action: 'spotify_artist_confirmed',
                  spotifyArtistId: artist.id,
                  artist,
                },
              ]
            : [
                'searchSpotifyArtist',
                { action: 'spotify_skipped', scratchName: 'Nora Vale' },
              ],
          ['checkHandle', { action: 'check_handle', handle }],
        ];
    const messageId = 'assistant:' + turn.id;
    const chunks: unknown[] = [
      { type: 'start', messageId },
      { type: 'start-step' },
    ];
    const parts = tools.map(([toolName, output]) => {
      const toolCallId = messageId + toolName;
      chunks.push(
        { type: 'tool-input-available', toolCallId, toolName, input: {} },
        { type: 'tool-output-available', toolCallId, output }
      );
      return {
        type: 'tool-' + toolName,
        toolCallId,
        state: 'output-available',
        input: {},
        output,
      };
    });
    messages.push(turn, { role: 'assistant', id: messageId, parts });
    chunks.push(
      { type: 'finish-step' },
      { type: 'finish', finishReason: 'stop' }
    );
    return route.fulfill({
      contentType: 'text/event-stream',
      body:
        chunks.map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') +
        'data: [DONE]\n\n',
    });
  });
  await page.route('**/api/journey/step', route => {
    const data = route.request().postDataJSON();
    if (data.outcome !== 'error')
      events.push(
        data.reason === 'waitlist' ? 'waitlist_decision_rendered' : data.step
      );
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/auth/email-otp/send-verification-otp**', route =>
    route.fulfill({ json: { success: true } })
  );
  await page.route('**/api/auth/sign-in/email-otp**', async route => {
    const body = route.request().postDataJSON();
    expect(body.email).toBe(email);
    if (body.otp !== '424242')
      return route.fulfill({
        status: 400,
        json: { code: 'INVALID_OTP', message: 'Incorrect code' },
      });
    await expect(page.getByLabel('Digit 1 of 6')).toBeDisabled();
    await expectSingleDigits(page, body.otp);
    signedIn = true;
    authenticated++;
    return route.fulfill({ json: { user, token: 'test-session' } });
  });
  await page.route('**/api/auth/get-session**', route =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(
        signedIn
          ? {
              user,
              session: {
                id: 'test-session',
                userId: user.id,
                expiresAt: new Date(Date.now() + 3600000),
              },
            }
          : null
      ),
    })
  );
  await page.route('**/api/onboarding/conversation', route =>
    route.fulfill({
      json: {
        identityId: signedIn ? user.id : null,
        conversationId: 'fixture',
        messages,
        owned: false,
      },
    })
  );
  await page.route('**/api/onboarding/claim', route => {
    expect(signedIn).toBe(true);
    claimCount++;
    return route.fulfill({
      json: matched
        ? { claimed: 1, readyForCheckout: true }
        : {
            claimed: 1,
            waitlist: { entryId: 'test-entry', status: 'pending' },
          },
    });
  });
  return async () => {
    await expect.poll(() => claimCount).toBe(1);
    expect(authenticated).toBe(1);
    for (const step of [
      'auth_start',
      'chat_completed',
      matched ? 'qualified' : 'waitlist_decision_rendered',
    ]) {
      expect(
        events.filter(event => event === step),
        step
      ).toHaveLength(1);
    }
    if (!matched)
      await expect
        .poll(() => events.filter(event => event === 'claim_complete'))
        .toHaveLength(1);
  };
}
