import { execFileSync } from 'node:child_process';
import type { Session } from 'electron';

/**
 * Staging firewall access (Jovie Staging app only).
 *
 * The Jovie Vercel project runs Bot Protection in challenge mode, and the
 * Electron shell cannot pass the browser challenge ("Failed to verify your
 * browser, Code 11"). A Vercel WAF custom rule bypasses Bot Protection on the
 * staging host only when this header carries the shared access value.
 *
 * The value is never baked into the build: the repo and the desktop-staging
 * release assets are public, so anything compiled in is public. It lives in
 * the macOS Keychain of the machine that runs the staging app and is read at
 * startup. With no Keychain item the app behaves exactly as before.
 */
export const STAGING_ACCESS_HEADER = 'x-jovie-staging-access';
export const STAGING_ACCESS_KEYCHAIN_SERVICE =
  'app.jov.ie.staging.firewall-access';
export const STAGING_ACCESS_KEYCHAIN_ACCOUNT = 'jovie-staging';
export const STAGING_ACCESS_ORIGIN = 'https://staging.jov.ie';

const ACCESS_VALUE = /^[A-Za-z0-9_-]{32,128}$/;
const KEYCHAIN_READ_TIMEOUT_MS = 2_000;

type ExecFileSyncLike = (
  file: string,
  args: readonly string[],
  options: {
    encoding: 'utf8';
    timeout: number;
    stdio: ['ignore', 'pipe', 'ignore'];
  }
) => string;

const defaultExecFileSync: ExecFileSyncLike = (file, args, options) =>
  execFileSync(file, [...args], options);

export function readStagingAccessValue(
  deps: {
    readonly platform?: NodeJS.Platform;
    readonly execFileSync?: ExecFileSyncLike;
  } = {}
): string | null {
  const platform = deps.platform ?? process.platform;
  if (platform !== 'darwin') return null;

  const run = deps.execFileSync ?? defaultExecFileSync;
  try {
    const value = run(
      '/usr/bin/security',
      [
        'find-generic-password',
        '-s',
        STAGING_ACCESS_KEYCHAIN_SERVICE,
        '-a',
        STAGING_ACCESS_KEYCHAIN_ACCOUNT,
        '-w',
      ],
      {
        encoding: 'utf8',
        timeout: KEYCHAIN_READ_TIMEOUT_MS,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    ).trim();
    return ACCESS_VALUE.test(value) ? value : null;
  } catch {
    // Missing item, locked keychain or timeout: degrade to no header.
    return null;
  }
}

/**
 * Adds the access header to requests for the staging origin only. Returns
 * whether a listener was installed. Never installs for any other origin, so a
 * production or local build can never send the value anywhere.
 */
export function installStagingFirewallAccess(input: {
  readonly session: Pick<Session, 'webRequest'>;
  readonly appOrigin: string;
  readonly value: string | null;
}): boolean {
  if (input.value === null || !ACCESS_VALUE.test(input.value)) return false;

  let origin: string;
  try {
    origin = new URL(input.appOrigin).origin;
  } catch {
    return false;
  }
  if (origin !== STAGING_ACCESS_ORIGIN) return false;

  const value = input.value;
  input.session.webRequest.onBeforeSendHeaders(
    { urls: [`${origin}/*`] },
    (details, callback) => {
      let requestOrigin: string | null = null;
      try {
        requestOrigin = new URL(details.url).origin;
      } catch {
        requestOrigin = null;
      }
      if (requestOrigin !== origin) {
        callback({ requestHeaders: details.requestHeaders });
        return;
      }
      callback({
        requestHeaders: {
          ...details.requestHeaders,
          [STAGING_ACCESS_HEADER]: value,
        },
      });
    }
  );
  return true;
}
