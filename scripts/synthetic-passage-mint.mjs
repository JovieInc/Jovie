#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
/**
 * The sanctioned way for our own agents (cert, demo, QA, golden-path walks)
 * through the /start bot check in production.
 *
 *   doppler run --project jovie-web --config prd -- \
 *     node scripts/synthetic-passage-mint.mjs [--scope onboarding_chat] [--sub <canary>] [--run <id>]
 *
 * prints one canary passage token (format and checks: apps/web/lib/synthetic/
 * passage-token.ts). Send it as the `x-jovie-synthetic-passage` header on
 * every same-origin request: /start then renders Cloudflare's test sitekey
 * and /api/chat verifies in test mode. Each token is single use on
 * /api/chat, lives at most 10 minutes, is bound to a canary identity, and is
 * rate limited server-side (12/hour), so a leaked token is worth one chat.
 * Playwright callers use `installPassageRoute`, which re-mints per chat send.
 *
 * Without a token, headless agents still get through on the unverified
 * /start budget (4 fresh chats per IP per hour), which exists for real
 * people whose browsers cannot run Turnstile. Agents must not spend it.
 */
import { passage } from './lib/synthetic-passage.mjs';
export const { PASSAGE_TOKEN_HEADER } = passage;
export const DEFAULT_PASSAGE_SUBJECT = 'browse-ready+chat-health@jov.ie';

export function mintPassageTokenFromSecret(
  rootSecret,
  {
    sub = DEFAULT_PASSAGE_SUBJECT,
    scp = 'onboarding_chat',
    run = `agent${Date.now().toString(36)}`,
    ttl = 600,
  } = {}
) {
  if (!passage.PASSAGE_TOKEN_SCOPES.includes(scp))
    throw new Error(`unknown passage scope ${scp}`);
  if (!sub.startsWith('browse-ready+'))
    throw new Error('refusing non-creator passage subject');
  return passage.mintPassageToken(passage.derivePassageKey(rootSecret), {
    sub,
    scp,
    run,
    ttlSeconds: Math.min(ttl, passage.PASSAGE_TOKEN_MAX_TTL_SECONDS),
  });
}

/**
 * Attach a passage token to every same-origin request of a Playwright page,
 * minting a fresh one for each /api/chat POST (tokens are single use there).
 */
export async function installPassageRoute(
  page,
  { origin, rootSecret, sub, run, extraHeaders = {} }
) {
  const mint = () =>
    mintPassageTokenFromSecret(rootSecret, {
      sub,
      run,
      scp: 'onboarding_chat',
    });
  let token = mint();
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.continue();
    if (url.pathname === '/api/chat' && req.method() === 'POST') token = mint();
    return route.continue({
      headers: {
        ...req.headers(),
        ...extraHeaders,
        [PASSAGE_TOKEN_HEADER]: token,
      },
    });
  });
}

function main(argv) {
  const arg = name => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const token = mintPassageTokenFromSecret(process.env.CRON_SECRET ?? '', {
    sub: arg('sub'),
    scp: arg('scope'),
    run: arg('run'),
  });
  process.stdout.write(`${token}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exit(1);
  }
}
