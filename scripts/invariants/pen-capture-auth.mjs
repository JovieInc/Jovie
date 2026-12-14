#!/usr/bin/env node
/**
 * Establish an ephemeral Playwright storageState for Golden Path Pen screenshot
 * capture of auth-required surfaces (`/app/chat`, `/billing/success`).
 *
 * Uses the deployed product's Better Auth email-OTP sign-in flow strictly for
 * sanctioned internal @jov.ie certification canaries so auth security is never
 * weakened and concurrent product-crawl E2E_PROD_USER_EMAIL OTPs never collide.
 */
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractProductionAuthOtp,
  waitForProductionAuthOtp,
} from '../lib/synthetic-otp.mjs';

/**
 * Default to the chat-health canary so `/app/chat` stays reachable for Pen
 * capture. The admitted canary is still allowlisted for billing-success and
 * other auth-required frames when explicitly passed via `--email`.
 * Unpublished or unfinished profiles redirect `/app/chat` → `/start`, which
 * the comparator correctly records as `capture-redirected-off-route`.
 */
export const DEFAULT_PEN_CAPTURE_EMAIL = 'browse-ready+chat-health@jov.ie';
export const ALLOWED_PEN_CAPTURE_EMAILS = Object.freeze([
  DEFAULT_PEN_CAPTURE_EMAIL,
  'browse-ready+canary-admitted@jov.ie',
]);

export function isAllowedPenCaptureEmail(email) {
  if (typeof email !== 'string') return false;
  return ALLOWED_PEN_CAPTURE_EMAILS.includes(email.trim().toLowerCase());
}

export { extractProductionAuthOtp as extractFreshOtp };

/**
 * @param {{
 *   origin?: string,
 *   outPath?: string,
 *   email?: string,
 *   databaseUrl?: string,
 *   loadRecord?: (email: string, startedAtMs: number) => Promise<any>,
 *   newRequestContext?: (opts: Record<string, unknown>) => Promise<any>,
 * }} options
 */
export async function mintPenCaptureStorageState({
  origin = 'https://jov.ie',
  outPath,
  email = DEFAULT_PEN_CAPTURE_EMAIL,
  databaseUrl = process.env.DATABASE_URL ?? '',
  loadRecord,
  newRequestContext,
} = {}) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!isAllowedPenCaptureEmail(normalizedEmail)) {
    throw new Error(`Refusing non-canary Pen capture identity: ${email}`);
  }
  if (!loadRecord && !databaseUrl.trim()) {
    throw new Error('Pen capture session requires DATABASE_URL.');
  }
  const canonicalOrigin = new URL(origin).origin;
  const createContext =
    newRequestContext ??
    (async opts => {
      const { request } = await import('playwright');
      return request.newContext(opts);
    });
  const api = await createContext({
    baseURL: canonicalOrigin,
    extraHTTPHeaders: {
      origin: canonicalOrigin,
      'x-synthetic-monitoring': 'pen-golden-path',
    },
  });
  try {
    const startedAtMs = Date.now();
    const send = await api.post('/api/auth/email-otp/send-verification-otp', {
      data: { email: normalizedEmail, type: 'sign-in' },
    });
    if (!send.ok()) {
      throw new Error(`Pen capture OTP send failed: HTTP ${send.status()}`);
    }
    const otp = await waitForProductionAuthOtp({
      email: normalizedEmail,
      startedAtMs,
      loadRecord,
      environment: { ...process.env, DATABASE_URL: databaseUrl },
      timeoutMs: 20_000,
      pollIntervalMs: 750,
    });
    const signIn = await api.post('/api/auth/sign-in/email-otp', {
      data: { email: normalizedEmail, otp },
    });
    if (!signIn.ok()) {
      throw new Error(
        `Pen capture OTP sign-in failed: HTTP ${signIn.status()}`
      );
    }
    const state = await api.storageState();
    if (!Array.isArray(state.cookies) || state.cookies.length === 0) {
      throw new Error('Pen capture sign-in returned no session cookies.');
    }
    if (outPath) {
      const resolved = resolve(outPath);
      mkdirSync(dirname(resolved), { recursive: true });
      writeFileSync(resolved, `${JSON.stringify(state)}\n`, { mode: 0o600 });
      chmodSync(resolved, 0o600);
    }
    return state;
  } finally {
    await api.dispose();
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  const argv = process.argv.slice(2);
  const arg = name => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const outPath = arg('out');
  if (!outPath) {
    process.stderr.write(
      'usage: pen-capture-auth.mjs --out FILE [--origin https://jov.ie] [--email EMAIL]\n'
    );
    process.exit(64);
  }
  mintPenCaptureStorageState({
    origin: arg('origin') ?? 'https://jov.ie',
    outPath,
    email: arg('email') ?? DEFAULT_PEN_CAPTURE_EMAIL,
  })
    .then(() => {
      process.stdout.write('Established ephemeral Pen capture session.\n');
    })
    .catch(error => {
      process.stderr.write(`${error?.message ?? error}\n`);
      process.exit(1);
    });
}
