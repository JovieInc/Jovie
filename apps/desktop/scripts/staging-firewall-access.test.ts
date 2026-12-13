import { expect, test, vi } from 'vitest';
import {
  installStagingFirewallAccess,
  readStagingAccessValue,
  STAGING_ACCESS_HEADER,
  STAGING_ACCESS_KEYCHAIN_ACCOUNT,
  STAGING_ACCESS_KEYCHAIN_SERVICE,
} from '../src/staging-firewall-access.ts';

const VALUE = 'a'.repeat(48);

type Listener = (
  details: { url: string; requestHeaders: Record<string, string> },
  callback: (response: { requestHeaders: Record<string, string> }) => void
) => void;

function fakeSession() {
  const captured: { filter?: { urls: string[] }; listener?: Listener } = {};
  const session = {
    webRequest: {
      onBeforeSendHeaders: (filter: { urls: string[] }, listener: Listener) => {
        captured.filter = filter;
        captured.listener = listener;
      },
    },
  };
  return { session: session as never, captured };
}

function run(listener: Listener, url: string) {
  let out: Record<string, string> | undefined;
  listener({ url, requestHeaders: { Accept: 'text/html' } }, r => {
    out = r.requestHeaders;
  });
  return out;
}

test('adds the header to staging requests only', () => {
  const { session, captured } = fakeSession();
  expect(
    installStagingFirewallAccess({
      session,
      appOrigin: 'https://staging.jov.ie',
      value: VALUE,
    })
  ).toBe(true);
  expect(captured.filter).toEqual({ urls: ['https://staging.jov.ie/*'] });
  const listener = captured.listener as Listener;
  expect(run(listener, 'https://staging.jov.ie/app')).toEqual({
    Accept: 'text/html',
    [STAGING_ACCESS_HEADER]: VALUE,
  });
  // Defense in depth: never leaks to another origin even if the filter widens.
  expect(run(listener, 'https://jov.ie/app')).toEqual({ Accept: 'text/html' });
  expect(run(listener, 'https://clerk.jov.ie/x')).toEqual({
    Accept: 'text/html',
  });
});

test('never installs for production, local or a missing or malformed value', () => {
  for (const appOrigin of ['https://jov.ie', 'http://localhost:3100']) {
    const { session, captured } = fakeSession();
    expect(
      installStagingFirewallAccess({ session, appOrigin, value: VALUE })
    ).toBe(false);
    expect(captured.listener).toBeUndefined();
  }
  for (const value of [null, '', 'short', 'has spaces in it'.repeat(4)]) {
    const { session, captured } = fakeSession();
    expect(
      installStagingFirewallAccess({
        session,
        appOrigin: 'https://staging.jov.ie',
        value,
      })
    ).toBe(false);
    expect(captured.listener).toBeUndefined();
  }
});

test('reads the value from the macOS Keychain item', () => {
  const exec = vi.fn(() => `${VALUE}\n`);
  expect(
    readStagingAccessValue({ platform: 'darwin', execFileSync: exec })
  ).toBe(VALUE);
  expect(exec).toHaveBeenCalledWith(
    '/usr/bin/security',
    [
      'find-generic-password',
      '-s',
      STAGING_ACCESS_KEYCHAIN_SERVICE,
      '-a',
      STAGING_ACCESS_KEYCHAIN_ACCOUNT,
      '-w',
    ],
    expect.objectContaining({ timeout: 2_000 })
  );
});

test('degrades to no header when the Keychain has nothing usable', () => {
  const missing = vi.fn(() => {
    throw new Error('The specified item could not be found in the keychain.');
  });
  expect(
    readStagingAccessValue({ platform: 'darwin', execFileSync: missing })
  ).toBeNull();
  expect(
    readStagingAccessValue({ platform: 'darwin', execFileSync: () => 'nope' })
  ).toBeNull();
  const exec = vi.fn(() => VALUE);
  expect(
    readStagingAccessValue({ platform: 'linux', execFileSync: exec })
  ).toBeNull();
  expect(exec).not.toHaveBeenCalled();
});
