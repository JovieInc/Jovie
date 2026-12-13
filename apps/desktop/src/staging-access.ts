import { execFile } from 'node:child_process';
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

type ExecFileLike = (
  file: string,
  args: readonly string[],
  options: { encoding: 'utf8'; timeout: number },
  callback: (error: Error | null, stdout: string) => void
) => void;

const defaultExecFile: ExecFileLike = (file, args, options, callback) => {
  execFile(file, [...args], options, (error, stdout) =>
    callback(error, String(stdout ?? ''))
  );
};

/**
 * Reads the access value from the login Keychain without blocking the main
 * process. Resolves null when the item is missing, the Keychain is locked, the
 * read times out, the value has the wrong shape or this is not macOS.
 */
export function readStagingAccessValue(
  deps: {
    readonly platform?: NodeJS.Platform;
    readonly execFile?: ExecFileLike;
  } = {}
): Promise<string | null> {
  const platform = deps.platform ?? process.platform;
  if (platform !== 'darwin') return Promise.resolve(null);

  const run = deps.execFile ?? defaultExecFile;
  return new Promise(resolve => {
    try {
      run(
        '/usr/bin/security',
        [
          'find-generic-password',
          '-s',
          STAGING_ACCESS_KEYCHAIN_SERVICE,
          '-a',
          STAGING_ACCESS_KEYCHAIN_ACCOUNT,
          '-w',
        ],
        { encoding: 'utf8', timeout: KEYCHAIN_READ_TIMEOUT_MS },
        (error, stdout) => {
          if (error) {
            resolve(null);
            return;
          }
          const value = stdout.trim();
          resolve(ACCESS_VALUE.test(value) ? value : null);
        }
      );
    } catch {
      resolve(null);
    }
  });
}

/**
 * Adds the access header to requests for the staging origin only, once the
 * Keychain read resolves with a valid value. Returns whether a listener was
 * installed. Never installs for any other origin, so a
 * production or local build can never send the value anywhere.
 */
export function installStagingFirewallAccess(input: {
  readonly session: Pick<Session, 'webRequest'>;
  readonly appOrigin: string;
  readonly value: Promise<string | null>;
}): boolean {
  let origin: string;
  try {
    origin = new URL(input.appOrigin).origin;
  } catch {
    return false;
  }
  if (origin !== STAGING_ACCESS_ORIGIN) return false;

  const valuePromise = input.value.then(
    v => (v !== null && ACCESS_VALUE.test(v) ? v : null),
    () => null
  );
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
      // Electron lets the callback run later, so the first request waits for
      // the Keychain read instead of reaching the checkpoint without it.
      void valuePromise.then(value => {
        callback({
          requestHeaders:
            value === null
              ? details.requestHeaders
              : { ...details.requestHeaders, [STAGING_ACCESS_HEADER]: value },
        });
      });
    }
  );
  return true;
}

let cachedAccessValue: Promise<string | null> | undefined;

/**
 * Window-creation entry point: the staging origin only, Keychain read once per
 * launch. Kept here so main.ts carries one call (bundle-size baseline).
 */
export function installStagingAccess(
  session: Pick<Session, 'webRequest'>,
  appOrigin: string,
  read: () => Promise<string | null> = readStagingAccessValue
): boolean {
  if (appOrigin !== STAGING_ACCESS_ORIGIN) return false;
  cachedAccessValue ??= read();
  return installStagingFirewallAccess({
    session,
    appOrigin,
    value: cachedAccessValue,
  });
}
