import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import {
  assertCanaryClaimProof,
  assertCatalogAnswer,
  requireSharedPreviewContext,
  runCertifiedWebFlow,
} from './flow-certified-web.mjs';
import flow from './flow-new-user.mjs';

const origin = 'https://jovie-exact-123.vercel.app';
const ids = ['homepage', 'claim', 'artist', 'profile-live', 'checkout'];
function fixture() {
  const events = [];
  const env = {
    GOLDEN_PATH_PREVIEW_CERTIFICATION: '1',
    EXPECTED_VERCEL_ENVIRONMENT: 'preview',
    EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: origin,
    BASE_URL: origin,
    PLAYWRIGHT_TEST_BASE_URL: origin,
    EXPECTED_COMMIT_SHA: 'a'.repeat(40),
    CERT_SOURCE_SHA: 'a'.repeat(40),
    PROD_CERT_DEPLOYMENT_ID: 'dpl_fixture',
    DATABASE_URL: 'fixture-only',
    SYNTHETIC_PASSAGE_KEY: 'fixture-only',
    STRIPE_TEST_ACCOUNT_ID: 'acct_fixture',
    STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY: 'price_fixture',
    STRIPE_WEBHOOK_SECRET: 'fixture-only',
    STRIPE_SECRET_KEY: 'sk_test_fixture',
  };
  const context = {
    page: /** @type {import('playwright').Page} */ (
      /** @type {unknown} */ ({})
    ),
    baseUrl: origin,
    account: { email: 'browse-ready+synthetic-prodcert-fixture@jov.ie' },
    config: {
      goldenPath: {
        accounts: {
          emailPattern: '^browse-ready\\+synthetic-prodcert-[a-z]+@jov\\.ie$',
        },
        stages: ids.map(id => ({ id, surface: 'web' })),
      },
    },
    snap: async id => {
      events.push(`snap:${id}`);
    },
  };
  const owned = {
    profileId: 'profile-fixture',
    handle: 'chosen-fixture',
    appUserId: 'canary-fixture',
  };
  const runtime = {
    prepare: async () => ({
      artist: {
        name: 'Selected Artist',
        url: 'https://open.spotify.com/artist/fixture',
      },
      dispose: async () => {
        events.push('cleanup');
      },
    }),
    otp: async () => '123456',
    verifyHomepage: async () => {
      events.push('homepage-semantic');
    },
    verifyClaim: async ({ claim }) => {
      assert.equal(claim.handle, owned.handle);
      events.push('same-user-and-handle');
      return owned;
    },
    verifyArtist: async () => {
      events.push('exact-artist-and-real-release');
    },
    verifyPublicRelease: async () => {
      events.push('open-exact-public-release');
    },
    verifyOffer: async () => {
      events.push('canonical-price-and-separate-reverse-trial');
    },
    completePaid: async ({ onPaidOutcome }) => {
      events.push('provider-paid-and-same-user-entitlement');
      await onPaidOutcome();
      events.push('paid-fixture-reset');
    },
  };
  const runLegacy = async ctx => {
    assert.equal(ctx.ORIGIN, origin);
    assert.equal(ctx.email, context.account.email);
    assert.equal(ctx.ARTIST, 'Selected Artist');
    assert.equal(await ctx.otp(100), '123456');
    await ctx.snap('homepage');
    await ctx.snap('claim chat');
    await ctx.snap('artist catalog preview');
    await ctx.snap('handle confirmed');
    await ctx.onClaimed({ handle: owned.handle });
    await ctx.snap('signed in and onboarding claimed');
    await ctx.snap('profile live');
  };
  return {
    context,
    env,
    events,
    runtime,
    options: { env, loadRuntime: async () => runtime, runLegacy },
  };
}

test('the shared contract binds real checkpoints to all five configured IDs', async () => {
  const { context, options, events } = fixture();
  await runCertifiedWebFlow(context, options);
  assert.deepEqual(events, [
    'homepage-semantic',
    'snap:homepage',
    'same-user-and-handle',
    'snap:claim',
    'exact-artist-and-real-release',
    'snap:artist',
    'open-exact-public-release',
    'snap:profile-live',
    'canonical-price-and-separate-reverse-trial',
    'provider-paid-and-same-user-entitlement',
    'snap:checkout',
    'paid-fixture-reset',
    'cleanup',
  ]);
});

for (const [
  name,
  mutate,
] of /** @type {Array<[string, (f: ReturnType<typeof fixture>) => void]>} */ ([
  [
    'production environment',
    f => {
      f.env.EXPECTED_VERCEL_ENVIRONMENT = 'production';
    },
  ],
  [
    'mutable branch Preview',
    f => {
      f.context.baseUrl = 'https://jovie-git-main-team.vercel.app';
    },
  ],
  [
    'different exact origin',
    f => {
      f.env.EXPECTED_VERCEL_DEPLOYMENT_ORIGIN = 'https://other.vercel.app';
    },
  ],
  [
    'different recorded source SHA',
    f => {
      f.env.CERT_SOURCE_SHA = 'b'.repeat(40);
    },
  ],
  [
    'missing recorded source SHA',
    f => {
      delete f.env.CERT_SOURCE_SHA;
    },
  ],
  [
    'non-canary account',
    f => {
      f.context.account.email = 'person@example.com';
    },
  ],
  [
    'live payment key',
    f => {
      f.env.STRIPE_SECRET_KEY = 'sk_live_fixture';
    },
  ],
  [
    'missing OTP database',
    f => {
      delete f.env.DATABASE_URL;
    },
  ],
  [
    'missing provider account pin',
    f => {
      delete f.env.STRIPE_TEST_ACCOUNT_ID;
    },
  ],
  [
    'unregistered stage',
    f => {
      f.context.config.goldenPath.stages[1].id = 'claim chat';
    },
  ],
]))
  test(`negative control: ${name} fails before runtime or browser traffic`, async () => {
    const f = fixture();
    mutate(f);
    let loaded = false;
    await assert.rejects(
      runCertifiedWebFlow(f.context, {
        ...f.options,
        loadRuntime: async () => {
          loaded = true;
          return f.runtime;
        },
      })
    );
    assert.equal(loaded, false);
    assert.deepEqual(f.events, []);
  });

for (const [method, absent] of [
  ['verifyClaim', 'claim'],
  ['verifyArtist', 'artist'],
  ['verifyPublicRelease', 'profile-live'],
  ['verifyOffer', 'checkout'],
  ['completePaid', 'checkout'],
])
  test(`negative control: failed ${method} cannot mint its stage`, async () => {
    const f = fixture();
    f.runtime[method] = async () => {
      throw new Error('known-bad semantic outcome');
    };
    await assert.rejects(
      runCertifiedWebFlow(f.context, f.options),
      /known-bad semantic outcome/
    );
    assert.ok(!f.events.includes(`snap:${absent}`));
    assert.equal(f.events.at(-1), 'cleanup');
  });

test('returning from a payment stub cannot certify checkout', async () => {
  const f = fixture();
  f.runtime.completePaid = async () => {};
  await assert.rejects(
    runCertifiedWebFlow(f.context, f.options),
    /real paid outcome before fixture cleanup/
  );
  assert.ok(!f.events.includes('snap:checkout'));
  assert.equal(f.events.at(-1), 'cleanup');
});

test('the registered default detects the shared caller before interpreting legacy arguments', async () => {
  await assert.rejects(
    flow(
      /** @type {import('./flow-certified-web.mjs').SharedWalkContext} */ (
        /** @type {unknown} */ ({
          baseUrl: 'https://jov.ie',
          account: {},
          config: {},
        })
      )
    ),
    /Preview/
  );
  assert.equal(typeof requireSharedPreviewContext, 'function');
});

test('the catalog oracle rejects wrong answers, echoes, quota walls and error bodies', () => {
  assert.doesNotThrow(() =>
    assertCatalogAnswer('“Signal Fires”', 'Signal Fires')
  );
  for (const reply of [
    'What is the title of my most recent release? Reply with its title.',
    'Your latest release is an unrelated title.',
    'Your latest release is not Signal Fires.',
    'Your latest release is Different Song. Signal Fires is an older release.',
    'Weekly AI message limit reached. Signal Fires.',
    'Something went wrong while finding Signal Fires.',
    '',
  ])
    assert.throws(() => assertCatalogAnswer(reply, 'Signal Fires'));
  assert.doesNotThrow(() => assertCatalogAnswer('A', 'A'));
  assert.throws(() =>
    assertCatalogAnswer('A different title is the latest release.', 'A')
  );
});

test('same-user proof rejects foreign sessions, changed handles, wrong artists and duplicate ownership', () => {
  const claim = {
    email: 'canary@example.invalid',
    profileId: 'profile-1',
    handle: 'chosen',
    conversationId: 'conversation-1',
  };
  const artist = { spotifyId: 'selected-artist', name: 'Selected Artist' };
  const session = { user: { id: 'auth-1', email: claim.email } };
  const owner = {
    appUserId: 'user-1',
    claimId: 'claim-1',
    betterAuthUserId: 'auth-1',
    activeProfileId: claim.profileId,
    handle: claim.handle,
    spotifyArtistId: artist.spotifyId,
    artistName: artist.name,
    isPublic: true,
    isClaimed: true,
    claimCount: 1,
    conversationProfileId: claim.profileId,
    conversationUserId: 'user-1',
  };
  assert.doesNotThrow(() =>
    assertCanaryClaimProof(owner, session, claim, artist)
  );
  for (const mutation of [
    { betterAuthUserId: 'foreign-auth' },
    { handle: 'silently-replaced' },
    { spotifyArtistId: 'other-artist' },
    { artistName: 'Placeholder Artist' },
    { activeProfileId: 'another-profile' },
    { conversationProfileId: 'another-profile' },
    { conversationUserId: 'another-user' },
    { claimCount: 2 },
    { claimId: '' },
    { isPublic: false },
    { isClaimed: false },
  ])
    assert.throws(() =>
      assertCanaryClaimProof({ ...owner, ...mutation }, session, claim, artist)
    );
  assert.throws(() =>
    assertCanaryClaimProof(
      owner,
      { user: { ...session.user, email: 'another@example.invalid' } },
      claim,
      artist
    )
  );
  assert.throws(() => assertCanaryClaimProof(null, session, claim, artist));
});

function legacyFixture(profileStatus = 200) {
  let url = origin;
  let handle;
  const snapshots = [];
  const element = (key = '') => {
    const item = {
      first: () => item,
      last: () => item,
      filter: () => item,
      and: () => item,
      getByTestId: element,
      getByLabel: element,
      waitFor: async () => {},
      isVisible: async () => false,
      click: async () => {
        if (key === 'Claim your profile') url = `${origin}/start`;
      },
      fill: async value => {
        if (key === 'Edit Proposed Handle') handle = value;
      },
    };
    return item;
  };
  const page = Object.assign(new EventEmitter(), {
    goto: async target => {
      url = target;
      return { status: () => (target === origin ? 200 : profileStatus) };
    },
    url: () => url,
    waitForURL: async predicate => {
      assert.equal(predicate(new URL(url)), true);
    },
    waitForResponse: async () => ({
      ok: () => true,
      status: () => 200,
      json: async () => ({
        profile: { profileId: 'profile-fixture', handle },
        conversationId: 'conversation-fixture',
      }),
    }),
    getByRole: (_role, { name }) => element(name),
    getByTestId: element,
    getByLabel: element,
    getByText: () => element(),
    locator: () => element(),
  });
  const context =
    /** @type {import('./flow-new-user.mjs').LegacyWalkContext} */ (
      /** @type {unknown} */ ({
        page,
        ORIGIN: origin,
        ARTIST: 'Selected Artist',
        ARTIST_SPOTIFY: 'https://open.spotify.com/artist/fixture',
        email: 'browse-ready+synthetic-prodcert-fixture@jov.ie',
        otp: async () => '123456',
        snap: async (...args) => {
          snapshots.push(args);
        },
      })
    );
  return { context, snapshots };
}

test('legacy recorder arguments and labels still execute the existing real flow', async () => {
  const { context, snapshots } = legacyFixture();
  await flow(context);
  assert.equal(snapshots[0][0], 'homepage');
  assert.equal(snapshots.at(-1)[0], 'profile live');
  assert.equal(snapshots.at(-1)[1].receiptReached, true);
  assert.ok(!snapshots.some(([id]) => id === 'checkout'));
});

test('legacy callers still reject a non-live public profile', async () => {
  const { context, snapshots } = legacyFixture(404);
  await assert.rejects(flow(context), /Public profile did not return HTTP 200/);
  assert.ok(!snapshots.some(([id]) => id === 'profile live'));
});
