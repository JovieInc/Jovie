import { expect, test, vi } from 'vitest';
import {
  installStagingAccess,
  installStagingFirewallAccess,
  readStagingAccessValue,
  STAGING_ACCESS_HEADER,
  STAGING_ACCESS_KEYCHAIN_ACCOUNT,
  STAGING_ACCESS_KEYCHAIN_SERVICE,
} from '../src/staging-access.ts';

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
  return new Promise<Record<string, string>>(resolve => {
    listener({ url, requestHeaders: { Accept: 'text/html' } }, r =>
      resolve(r.requestHeaders)
    );
  });
}

type ExecCallback = (error: Error | null, stdout: string) => void;
function fakeExec(result: { error?: Error; stdout?: string }) {
  return vi.fn(
    (
      _file: string,
      _args: readonly string[],
      _options: { encoding: 'utf8'; timeout: number },
      callback: ExecCallback
    ) => {
      setTimeout(() => callback(result.error ?? null, result.stdout ?? ''), 0);
    }
  );
}

test('adds the header to staging requests once the value resolves', async () => {
  const { session, captured } = fakeSession();
  expect(
    installStagingFirewallAccess({
      session,
      appOrigin: 'https://staging.jov.ie',
      value: Promise.resolve(VALUE),
    })
  ).toBe(true);
  expect(captured.filter).toEqual({ urls: ['https://staging.jov.ie/*'] });
  const listener = captured.listener as Listener;
  expect(await run(listener, 'https://staging.jov.ie/app')).toEqual({
    Accept: 'text/html',
    [STAGING_ACCESS_HEADER]: VALUE,
  });
  // Defense in depth: never leaks to another origin even if the filter widens.
  expect(await run(listener, 'https://jov.ie/app')).toEqual({
    Accept: 'text/html',
  });
  expect(await run(listener, 'https://clerk.jov.ie/x')).toEqual({
    Accept: 'text/html',
  });
});

test('passes requests through unchanged when the value is missing or malformed', async () => {
  for (const value of [
    Promise.resolve(null),
    Promise.resolve('short'),
    Promise.resolve('has spaces in it'.repeat(4)),
    Promise.reject(new Error('keychain locked')),
  ]) {
    const { session, captured } = fakeSession();
    installStagingFirewallAccess({
      session,
      appOrigin: 'https://staging.jov.ie',
      value,
    });
    expect(
      await run(captured.listener as Listener, 'https://staging.jov.ie/')
    ).toEqual({ Accept: 'text/html' });
  }
});

test('never installs for production or local builds', () => {
  for (const appOrigin of ['https://jov.ie', 'http://localhost:3100', 'nope']) {
    const { session, captured } = fakeSession();
    expect(
      installStagingFirewallAccess({
        session,
        appOrigin,
        value: Promise.resolve(VALUE),
      })
    ).toBe(false);
    expect(captured.listener).toBeUndefined();
  }
});

test('reads the value from the macOS Keychain item without blocking', async () => {
  const exec = fakeExec({ stdout: `${VALUE}\n` });
  await expect(
    readStagingAccessValue({ platform: 'darwin', execFile: exec })
  ).resolves.toBe(VALUE);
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
    expect.objectContaining({ timeout: 2_000 }),
    expect.any(Function)
  );
});

test('degrades to no header when the Keychain has nothing usable', async () => {
  const missing = fakeExec({ error: new Error('item not found') });
  await expect(
    readStagingAccessValue({ platform: 'darwin', execFile: missing })
  ).resolves.toBeNull();
  await expect(
    readStagingAccessValue({
      platform: 'darwin',
      execFile: fakeExec({ stdout: 'nope' }),
    })
  ).resolves.toBeNull();
  const throws = vi.fn(() => {
    throw new Error('spawn failed');
  });
  await expect(
    readStagingAccessValue({ platform: 'darwin', execFile: throws })
  ).resolves.toBeNull();
  const exec = fakeExec({ stdout: VALUE });
  await expect(
    readStagingAccessValue({ platform: 'linux', execFile: exec })
  ).resolves.toBeNull();
  expect(exec).not.toHaveBeenCalled();
});

test('app entry point runs on staging only and reads the Keychain once', async () => {
  const read = vi.fn(() => Promise.resolve(VALUE));
  const prod = fakeSession();
  expect(installStagingAccess(prod.session, 'https://jov.ie', read)).toBe(
    false
  );
  expect(read).not.toHaveBeenCalled();
  const first = fakeSession();
  const second = fakeSession();
  expect(
    installStagingAccess(first.session, 'https://staging.jov.ie', read)
  ).toBe(true);
  installStagingAccess(second.session, 'https://staging.jov.ie', read);
  expect(read).toHaveBeenCalledTimes(1);
  expect(
    await run(second.captured.listener as Listener, 'https://staging.jov.ie/')
  ).toEqual({ Accept: 'text/html', [STAGING_ACCESS_HEADER]: VALUE });
});
