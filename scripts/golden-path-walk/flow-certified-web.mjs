import assert from 'node:assert/strict';
import { assertOutcome } from '../lib/outcome-verifier.mjs';
import { legacyNewUserFlow } from './flow-new-user.mjs';

/** @typedef {{page: import('playwright').Page, snap: (stage: string) => Promise<unknown>, baseUrl: string, account: {email: string}, config: {goldenPath: {accounts: {emailPattern: string}, stages: Array<{id: string, surface?: string}>}}}} SharedWalkContext */

const STAGES = ['homepage', 'claim', 'artist', 'profile-live', 'checkout'];

/** Check the existing Preview custody before loading drivers or touching a page. */
/** @param {SharedWalkContext} context @param {Record<string, string | undefined>} env */
export function requireSharedPreviewContext(
  { baseUrl, account, config },
  env = process.env
) {
  const url = new URL(baseUrl);
  assert.equal(
    url.protocol,
    'https:',
    'Certification requires an HTTPS Preview'
  );
  assert.ok(!url.username && !url.password && !url.search && !url.hash);
  assert.equal(
    env.GOLDEN_PATH_PREVIEW_CERTIFICATION,
    '1',
    'Certification requires the admitted Preview fixture'
  );
  assert.equal(
    env.EXPECTED_VERCEL_ENVIRONMENT,
    'preview',
    'Stripe certification cannot run against production'
  );
  assert.equal(
    url.origin,
    env.EXPECTED_VERCEL_DEPLOYMENT_ORIGIN,
    'Certification origin must match the exact Preview'
  );
  assert.equal(url.origin, env.BASE_URL);
  assert.equal(url.origin, env.PLAYWRIGHT_TEST_BASE_URL);
  assert.ok(
    url.hostname.endsWith('.vercel.app') && !url.hostname.includes('-git-'),
    'Certification requires an immutable Preview URL'
  );
  assert.match(env.EXPECTED_COMMIT_SHA ?? '', /^[a-f0-9]{40}$/u);
  assert.equal(
    env.CERT_SOURCE_SHA,
    env.EXPECTED_COMMIT_SHA,
    'Shared recording must identify the exact Preview build it exercises'
  );
  assert.match(env.PROD_CERT_DEPLOYMENT_ID ?? '', /^dpl_[A-Za-z0-9]+$/u);
  assert.ok(
    account?.email && config?.goldenPath?.accounts?.emailPattern,
    'Shared walker must supply its configured canary account'
  );
  assert.match(
    account.email,
    new RegExp(config.goldenPath.accounts.emailPattern, 'u')
  );
  assert.deepEqual(
    config.goldenPath.stages
      .filter(stage => stage.surface === 'web')
      .map(stage => stage.id),
    STAGES,
    'The web flow must bind every configured stage exactly once'
  );
  for (const name of [
    'DATABASE_URL',
    'SYNTHETIC_PASSAGE_KEY',
    'STRIPE_TEST_ACCOUNT_ID',
    'STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY',
    'STRIPE_WEBHOOK_SECRET',
  ]) {
    assert.ok(env[name], `Certification prerequisite missing: ${name}`);
  }
  assert.ok(
    env.STRIPE_SECRET_KEY?.startsWith('sk_test_'),
    'Certification requires the existing Stripe TEST key'
  );
  return url.origin;
}

/** A 200 reply or an echo is insufficient: require the actual imported title. */
export function assertCatalogAnswer(text, releaseTitle) {
  assert.ok(typeof releaseTitle === 'string' && releaseTitle.trim());
  const normalized = value =>
    value
      .normalize('NFKC')
      .trim()
      .replace(/^\*\*(.+)\*\*$/su, '$1')
      .replace(/^["“‘'](.+)["”’']$/su, '$1')
      .trim()
      .replace(/\s+/gu, ' ')
      .toLocaleLowerCase();
  assertOutcome(text, {
    label: 'same-artist catalog answer',
    minChars: 1,
    expect: answer => normalized(answer) === normalized(releaseTitle),
    expectDescription:
      'the title from this canary artist real imported release',
  });
}

/** Same-user proof is shared with the dependency-free deliberate-red controls. */
export function assertCanaryClaimProof(owner, session, claim, artist) {
  assert.ok(
    owner &&
      session?.user &&
      typeof session.user.id === 'string' &&
      session.user.id
  );
  assert.ok(
    typeof session.user.email === 'string' && typeof claim.email === 'string'
  );
  assert.equal(
    session.user.email.toLowerCase(),
    claim.email.toLowerCase(),
    'Session belongs to another canary'
  );
  assert.ok(typeof owner.appUserId === 'string' && owner.appUserId);
  assert.ok(typeof owner.claimId === 'string' && owner.claimId);
  assert.ok(typeof claim.conversationId === 'string' && claim.conversationId);
  for (const [key, expected] of Object.entries({
    betterAuthUserId: session.user.id,
    activeProfileId: claim.profileId,
    handle: claim.handle,
    spotifyArtistId: artist.spotifyId,
    artistName: artist.name,
    isPublic: true,
    isClaimed: true,
    claimCount: 1,
    conversationProfileId: claim.profileId,
    conversationUserId: owner.appUserId,
  }))
    assert.equal(owner[key], expected, `Claim ownership mismatch: ${key}`);
}

/**
 * The shared recorder owns the page, video, and stage snapshots. App-owned
 * canonical helpers own identity, import, Sandbox payment and entitlement proof.
 * Dependency injection is used only by the model-free negative controls.
 */
/** @param {SharedWalkContext} context @param {{env?: Record<string, string | undefined>, loadRuntime?: () => Promise<any>, runLegacy?: typeof legacyNewUserFlow}} options */
export async function runCertifiedWebFlow(
  context,
  { env = process.env, loadRuntime, runLegacy = legacyNewUserFlow } = {}
) {
  const origin = requireSharedPreviewContext(context, env);
  const runtime = await (
    loadRuntime ??
    (async () => {
      try {
        const runtimeModule =
          '../../apps/web/tests/e2e/helpers/shared-certification-web.ts';
        return await import(runtimeModule);
      } catch (cause) {
        throw new Error(
          'Certification runtime requires the repo Node pin and --import tsx with TSX_TSCONFIG_PATH=apps/web/tsconfig.json',
          { cause }
        );
      }
    })
  )();
  const { page, account, snap } = context;
  const fixture = await runtime.prepare({ page, account, origin });
  let owned;
  let checkoutRecorded = false;
  const captured = new Set();
  const capture = async stage => {
    assert.ok(
      !captured.has(stage),
      'A certification stage cannot be recorded twice'
    );
    await snap(stage);
    captured.add(stage);
  };
  try {
    await runLegacy({
      page,
      ORIGIN: origin,
      email: account.email,
      ARTIST: fixture.artist.name,
      ARTIST_SPOTIFY: fixture.artist.url,
      otp: startedAt => runtime.otp(account.email, startedAt),
      onClaimed: async claim => {
        owned = await runtime.verifyClaim({
          page,
          claim,
          artist: fixture.artist,
        });
      },
      snap: async label => {
        if (label === 'homepage') {
          await runtime.verifyHomepage(page);
          await capture('homepage');
        } else if (label === 'signed in and onboarding claimed') {
          assert.ok(
            owned,
            'Claim must prove the same signed-in canary and chosen handle'
          );
          await capture('claim');
          await runtime.verifyArtist({ page, owned, artist: fixture.artist });
          await capture('artist');
        } else if (label === 'profile live') {
          assert.ok(owned);
          await runtime.verifyPublicRelease({
            page,
            owned,
            artist: fixture.artist,
          });
          await capture('profile-live');
        }
      },
    });
    assert.ok(owned, 'A profile-shaped response is not same-user claim proof');
    await runtime.verifyOffer({ page, config: context.config, owned });
    await runtime.completePaid({
      page,
      owned,
      onPaidOutcome: async () => {
        await capture('checkout');
        checkoutRecorded = true;
      },
    });
    assert.ok(
      checkoutRecorded,
      'Checkout must capture the real paid outcome before fixture cleanup'
    );
    assert.deepEqual([...captured], STAGES);
  } finally {
    await fixture.dispose();
  }
}

export default runCertifiedWebFlow;
