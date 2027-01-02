import 'server-only';

import { oauthProvider } from '@better-auth/oauth-provider';
import { passkey } from '@better-auth/passkey';
import {
  type BetterAuthOptions,
  type BetterAuthPlugin,
  betterAuth,
} from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import {
  bearer,
  emailOTP,
  jwt,
  oneTap,
  oneTimeToken,
} from 'better-auth/plugins';
import { recordFunnelStep } from '@/lib/analytics/signup-funnel.server';
import { db } from '@/lib/db';
import {
  baAccounts,
  baJwks,
  baOauthAccessTokens,
  baOauthClientAssertions,
  baOauthClientResources,
  baOauthClients,
  baOauthConsents,
  baOauthRefreshTokens,
  baOauthResources,
  baPasskeys,
  baSessions,
  baUsers,
  baVerifications,
} from '@/lib/db/schema/better-auth';
import { env } from '@/lib/env';
import { publicEnv } from '@/lib/env-public';
import { captureError } from '@/lib/error-tracking';
import { raiseFounderAlert } from '@/lib/founder-alerts/server';
import { getAccountMetricCohort } from '@/lib/utils/email';
import { logger } from '@/lib/utils/logger';
import { adminPasskeyStepUp } from './admin-passkey-step-up';
import { generateAppleClientSecret } from './apple-client-secret';
import {
  emailOtpAtRest,
  encryptAccountIdTokenBeforeWrite,
  withIdTokenReadDecryption,
} from './ba-token-encryption';
import { sendEmailOtp } from './email-otp-sender';
import { mcpDynamicClientRegistrationOptions } from './mcp-dynamic-registration';
import { mcpOAuthRedirectGuard } from './mcp-redirect-guard';
import { oauthProviderErrorReturn } from './oauth-provider-error-return';
import { OAUTH_PROVIDER_TRUSTED_CLIENT_IDS } from './oauth-trusted-clients';
import { otpSendBotCheck } from './otp-send-bot-check';
import { otpSendFailure, reportSendFailure } from './otp-send-failure';
import { resolveOvieWebOrigin } from './ovie-web-origin';
import { resolvePasskeyRpId } from './passkey-rp-id';
import { provisionAppUser } from './provision';
import {
  AUTH_RATE_LIMIT_RULES,
  isDeterministicTestOtpEmail,
} from './rate-limit-rules';
import { authRateLimitStorage } from './rate-limit-storage';
import { assertNewAccountAdmission } from './signup-admission';

export {
  AUTH_RATE_LIMIT_RULES,
  isDeterministicTestOtpEmail,
} from './rate-limit-rules';

/**
 * Better Auth server instance (Clerk → Better Auth migration; see
 * docs/auth/better-auth-migration-plan.md).
 *
 * Inert at this commit: only app/api/auth/[...all]/route.ts imports it. The
 * identity flip (cached/gate/proxy/client) lands in later commits of the
 * same PR.
 */

export const DETERMINISTIC_TEST_OTP = '424242';

function redactTestEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at > 1 ? `${email.slice(0, 2)}***${email.slice(at)}` : '***';
}

/**
 * Trusted origins: production + staging + local dev + native deep-link
 * schemes. Exact Vercel deployment hosts (preview and production) are
 * added from VERCEL_URL / VERCEL_BRANCH_URL / VERCEL_PROJECT_PRODUCTION_URL —
 * never a bare *.vercel.app wildcard (plan eng row 36). Production
 * Controller smokes the staged `*.vercel.app` URL before the jov.ie alias
 * binds; that host must be trusted for cookie-bearing POSTs or Better Auth
 * CSRF rejects them. VERCEL_PROJECT_PRODUCTION_URL covers the project's
 * default `*-*.vercel.app` production domain, which Vercel keeps routable
 * beside the jov.ie alias (JOV-4344).
 */
export const STATIC_TRUSTED_ORIGINS = [
  'https://jov.ie',
  'https://staging.jov.ie',
  'https://appleid.apple.com',
  'http://localhost:3100',
  'ie.jov.jovie://',
  'jovie://',
  'logyourbody://',
] as const;

function originFromVercelHost(host: string | undefined): string | undefined {
  if (!host) return undefined;
  const trimmed = host.replace(/\/$/, '');
  if (!trimmed) return undefined;
  return trimmed.startsWith('http://') || trimmed.startsWith('https://')
    ? trimmed
    : `https://${trimmed}`;
}

export function resolveTrustedOrigins(): string[] {
  const vercelOrigins = [
    env.VERCEL_URL,
    env.VERCEL_BRANCH_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .map(originFromVercelHost)
    .filter((origin): origin is string => Boolean(origin));
  const ovieOrigin = resolveOvieWebOrigin(env.OVIE_WEB_ORIGIN, env);
  return [
    ...new Set([
      ...STATIC_TRUSTED_ORIGINS,
      ...vercelOrigins,
      ...(ovieOrigin ? [ovieOrigin.origin] : []),
    ]),
  ];
}

/**
 * Non-production fallback keeps local dev and CI builds working without a
 * configured secret. Production deploys (VERCEL_ENV=production) never fall
 * back: a missing BETTER_AUTH_SECRET fails fast inside better-auth.
 */
const NON_PRODUCTION_FALLBACK_SECRET =
  'jovie-non-production-better-auth-fallback-secret';

function resolveSecret(): string | undefined {
  if (env.BETTER_AUTH_SECRET) return env.BETTER_AUTH_SECRET;
  return env.VERCEL_ENV === 'production'
    ? undefined
    : NON_PRODUCTION_FALLBACK_SECRET;
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function resolveLocalBetterAuthUrl(): URL | undefined {
  if (
    env.VERCEL_ENV === 'preview' ||
    env.VERCEL_ENV === 'production' ||
    !env.BETTER_AUTH_URL
  ) {
    return undefined;
  }

  // A malformed BETTER_AUTH_URL must degrade to the non-local path, never
  // abort the build while prerendering (page-data collection runs this
  // module's import graph).
  let configuredUrl: URL;
  try {
    configuredUrl = new URL(env.BETTER_AUTH_URL);
  } catch {
    return undefined;
  }
  return LOOPBACK_HOSTNAMES.has(configuredUrl.hostname)
    ? configuredUrl
    : undefined;
}

function isNonVercelRuntime(): boolean {
  if (env.VERCEL_ENV !== 'preview' && env.VERCEL_ENV !== 'production') {
    return true;
  }
  // VERCEL_ENV alone is not proof of a Vercel runtime: Doppler env pulls and
  // local dogfood/QA runners can carry a leaked VERCEL_ENV while the process
  // still serves loopback ports (JOV-4382: Host "127.0.0.1:32117" rejected
  // with only the static allowed hosts). Real Vercel deployments always set
  // VERCEL=1, so only trust VERCEL_ENV when it is present.
  return process.env.VERCEL !== '1';
}

/**
 * Local dev / E2E servers can run on a non-default port (e.g. PORT=3200 for
 * parallel QA runs) while Doppler's BETTER_AUTH_URL stays pinned to 3100.
 * Trust the loopback host for the port this process actually serves so the
 * session lookup's host check doesn't 500 public routes. Loopback-only and
 * never applied to Vercel preview/production deployments.
 */
function resolveServingPortHosts(): string[] {
  if (!isNonVercelRuntime()) {
    return [];
  }
  const port = process.env.PORT?.trim();
  if (!port || !/^\d{2,5}$/.test(port)) {
    return [];
  }
  // Local visual QA and Playwright often use 127.0.0.1 while the dev server
  // advertises localhost. They are both loopback, but Better Auth validates
  // the request host exactly; allow both forms for this process port only.
  return [`localhost:${port}`, `127.0.0.1:${port}`];
}

/**
 * Worktree / Playwright / QA servers drift off PORT and BETTER_AUTH_URL
 * (JOV-5843 localhost:3193 vs PORT=3194). Better Auth matches allowedHosts
 * with the same globber as trustedOrigins, so `localhost:*` covers any
 * loopback port without widening production or preview.
 */
function resolveLoopbackHostPatterns(): string[] {
  if (!isNonVercelRuntime()) {
    return [];
  }
  return ['localhost:*', '127.0.0.1:*', '[::1]:*'];
}

function resolveBaseUrl(): NonNullable<BetterAuthOptions['baseURL']> {
  const localBetterAuthUrl = resolveLocalBetterAuthUrl();
  const ovieOrigin = resolveOvieWebOrigin(env.OVIE_WEB_ORIGIN, env);
  const localProtocol =
    localBetterAuthUrl?.protocol === 'http:' ||
    env.VERCEL_ENV === 'development' ||
    (!env.VERCEL_ENV && env.NODE_ENV !== 'production');

  return {
    allowedHosts: [
      ...new Set(
        [
          'jov.ie',
          'www.jov.ie',
          'staging.jov.ie',
          'localhost:3100',
          localBetterAuthUrl?.host,
          ...resolveServingPortHosts(),
          ...resolveLoopbackHostPatterns(),
          env.VERCEL_URL,
          env.VERCEL_BRANCH_URL,
          env.VERCEL_PROJECT_PRODUCTION_URL,
          ovieOrigin?.host,
        ].filter((host): host is string => Boolean(host))
      ),
    ],
    // A development server can serve local HTTP and a configured remote
    // HTTPS Ovie origin. Let Better Auth use each request's scheme in that
    // mixed case instead of forcing remote callbacks onto HTTP.
    protocol:
      localProtocol &&
      ovieOrigin &&
      !LOOPBACK_HOSTNAMES.has(ovieOrigin.hostname)
        ? undefined
        : localProtocol
          ? 'http'
          : 'https',
  };
}

/** Providers are included only when their credentials exist (env-gated). */
function buildSocialProviders(): NonNullable<
  BetterAuthOptions['socialProviders']
> {
  const providers: NonNullable<BetterAuthOptions['socialProviders']> = {};
  if (env.AUTH_GOOGLE_CLIENT_ID && env.AUTH_GOOGLE_CLIENT_SECRET) {
    providers.google = {
      clientId: env.AUTH_GOOGLE_CLIENT_ID,
      clientSecret: env.AUTH_GOOGLE_CLIENT_SECRET,
      prompt: 'select_account',
    };
  }
  if (
    env.AUTH_APPLE_CLIENT_ID &&
    env.AUTH_APPLE_TEAM_ID &&
    env.AUTH_APPLE_KEY_ID &&
    env.AUTH_APPLE_PRIVATE_KEY
  ) {
    try {
      providers.apple = {
        clientId: env.AUTH_APPLE_CLIENT_ID,
        // better-auth@1.6.23 requires a pre-signed ES256 JWT (verified against
        // the installed source) — minted from the .p8 components.
        clientSecret: generateAppleClientSecret(),
        // Lets the iOS app's native Sign in with Apple id_token (audience =
        // bundle id) verify against the same provider.
        appBundleIdentifier: 'ie.jov.jovie',
      };
    } catch (error) {
      // Prefer degraded Apple sign-in over failing the entire production build
      // when preview/Vercel env has a corrupt AUTH_APPLE_PRIVATE_KEY.
      console.error(
        '[better-auth] Skipping Apple provider — invalid AUTH_APPLE_PRIVATE_KEY',
        error
      );
    }
  }
  return providers;
}

function buildPlugins() {
  const googleOneTapClientId = publicEnv.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  return [
    emailOTP({
      expiresIn: 600,
      allowedAttempts: 5,
      // Envelope encrypt, with plaintext passthrough for in-flight codes.
      // sendVerificationOTP still receives the plaintext from generateOTP.
      storeOTP: emailOtpAtRest,
      // Returning '' falls through to better-auth's default generator
      // (`generateOTP(...) || defaultOTPGenerator(...)` at 1.6.23).
      generateOTP: ({ email }) => {
        if (!isDeterministicTestOtpEmail(email)) return '';
        // Every use of the deterministic code is logged (redacted address).
        console.info(
          `[auth] deterministic test OTP issued ${JSON.stringify({
            vercelEnv: env.VERCEL_ENV ?? 'unset',
            email: redactTestEmail(email),
          })}`
        );
        return DETERMINISTIC_TEST_OTP;
      },
      // Outcome logging + fail-closed send: see email-otp-sender.ts.
      sendVerificationOTP: (input, ctx) =>
        reportSendFailure(ctx, () => sendEmailOtp(input)),
    }),
    otpSendBotCheck(),
    otpSendFailure(),
    ...(googleOneTapClientId
      ? [oneTap({ clientId: googleOneTapClientId })]
      : []),
    bearer(),
    jwt({
      disableSettingJwtHeader: true,
      jwks: {
        keyPairConfig: { alg: 'EdDSA', crv: 'Ed25519' },
        rotationInterval: 60 * 60 * 24 * 30,
        gracePeriod: 60 * 60 * 24 * 30,
      },
    }),
    mcpOAuthRedirectGuard(),
    oauthProvider({
      loginPage: '/identity',
      consentPage: '/identity',
      signup: { page: '/identity' },
      scopes: ['openid', 'profile', 'email', 'offline_access'],
      grantTypes: ['authorization_code', 'refresh_token'],
      ...mcpDynamicClientRegistrationOptions(),
      accessTokenExpiresIn: 15 * 60,
      refreshTokenExpiresIn: 60 * 60 * 24 * 30,
      storeClientSecret: 'hashed',
      storeTokens: 'hashed',
      cachedTrustedClients: new Set(OAUTH_PROVIDER_TRUSTED_CLIENT_IDS),
    }) as BetterAuthPlugin,
    oauthProviderErrorReturn(),
    oneTimeToken({
      expiresIn: 5,
      disableClientRequest: true,
      storeToken: 'hashed',
    }),
    // Admin second factor (JOV-4806): Touch ID / platform passkeys.
    // publicEnv carries the loopback origin. The server env proxy drops
    // NEXT_PUBLIC_* keys, which would leave rpID stuck on localhost.
    passkey({
      rpName: 'Jovie',
      rpID: resolvePasskeyRpId({
        VERCEL_ENV: env.VERCEL_ENV,
        NEXT_PUBLIC_APP_URL: publicEnv.NEXT_PUBLIC_APP_URL,
      }),
    }),
    adminPasskeyStepUp(),
    // nextCookies MUST stay last so Set-Cookie propagates through Next.js
    // server actions (better-auth docs + plan).
    nextCookies(),
  ];
}

export const auth = betterAuth({
  appName: 'Jovie',
  baseURL: resolveBaseUrl(),
  secret: resolveSecret(),
  disabledPaths: ['/token'],
  // 1.7.25 setTokenUtil encrypts access/refresh only. id_token is
  // encrypted on write below and decrypted on read here.
  account: { encryptOAuthTokens: true },
  database: (options: BetterAuthOptions) =>
    withIdTokenReadDecryption(
      drizzleAdapter(db, {
        provider: 'pg',
        // Explicit: the repo bans db.transaction(); do not rely on the adapter
        // default staying false (plan eng row 32).
        transaction: false,
        schema: {
          user: baUsers,
          session: baSessions,
          account: baAccounts,
          verification: baVerifications,
          jwks: baJwks,
          oauthClient: baOauthClients,
          oauthRefreshToken: baOauthRefreshTokens,
          oauthAccessToken: baOauthAccessTokens,
          oauthConsent: baOauthConsents,
          oauthResource: baOauthResources,
          oauthClientResource: baOauthClientResources,
          oauthClientAssertion: baOauthClientAssertions,
          passkey: baPasskeys,
        },
      })(options)
    ),
  socialProviders: buildSocialProviders(),
  session: {
    expiresIn: 604800, // 7 days
    updateAge: 86400, // roll expiry at most once per day
    cookieCache: { enabled: true, maxAge: 120 },
    // Postgres is the durable session store. The cookie cache covers repeat
    // reads for two minutes. Privileged routes bypass it via session:'fresh'.
    // Redis is not a session replica.
    storeSessionInDatabase: true,
  },
  verification: {
    // OTP and other one-time values stay in ba_verifications.
    storeInDatabase: true,
  },
  rateLimit: {
    enabled: true,
    customStorage: authRateLimitStorage,
    customRules: AUTH_RATE_LIMIT_RULES,
  },
  trustedOrigins: () => resolveTrustedOrigins(),
  databaseHooks: {
    account: {
      create: { before: encryptAccountIdTokenBeforeWrite },
      update: { before: encryptAccountIdTokenBeforeWrite },
    },
    user: {
      create: {
        before: assertNewAccountAdmission,
        after: async user => {
          try {
            const appUserId = await provisionAppUser({
              betterAuthUserId: user.id,
              email: user.email,
              emailVerified: user.emailVerified,
              name: user.name,
            });
            if (appUserId)
              raiseFounderAlert({
                kind: 'signup',
                eventKey: appUserId,
                account: { id: appUserId, email: user.email },
                occurredAt: new Date(),
              });
            // A new account is the signup funnel's auth success. Sign-ins of
            // existing accounts never reach this hook.
            await recordFunnelStep({
              funnel: 'artist_signup',
              step: 'auth_success',
              cohort: getAccountMetricCohort(user.email),
            });
          } catch (error) {
            // provisionAppUser never throws by contract; this is
            // belt-and-braces so the auth callback can never fail here.
            // gate.ts lazy-create heals on the next request.
            try {
              logger.error('[auth] provision hook failed', error);
              await captureError('Better Auth provision hook failed', error, {
                betterAuthUserId: user.id,
                operation: 'databaseHooks.user.create.after',
              });
            } catch (telemetryError) {
              // Telemetry must never turn the fail-open repair path into an
              // auth failure. The next request still heals through gate.ts.
              console.error(
                '[auth] provision hook telemetry failed',
                telemetryError
              );
            }
          }
        },
      },
    },
  },
  telemetry: { enabled: false },
  plugins: buildPlugins(),
});
