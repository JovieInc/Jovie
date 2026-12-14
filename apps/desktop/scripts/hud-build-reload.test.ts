import { expect, test, vi } from 'vitest';
import {
  createBuildHeaderWatcher,
  decideHudBuildReload,
  fetchHudBuildFingerprint,
  fingerprintFromCompletedResponse,
  getHudBuildFingerprint,
  isHudRoutePath,
  isWebBuildReloadPath,
  shouldCheckWebBuild,
  shouldReloadWindowForWebBuild,
  startWebBuildWatch,
  UNSENT_INPUT_PROBE,
  WEB_BUILD_ACTIVE_IDLE_SECONDS,
  WEB_BUILD_ACTIVITY_TICK_MS,
  WEB_BUILD_CHECK_MIN_INTERVAL_MS,
  WEB_BUILD_RELOAD_IDLE_SECONDS,
} from '../src/hud-build-reload.ts';

test('hud build fingerprint prefers commit sha over build id', () => {
  expect(
    getHudBuildFingerprint({
      buildId: 'build-123',
      commitSha: ' abcdef1 ',
    })
  ).toBe('sha:abcdef1');
});

test('hud build fingerprint falls back to stable build id', () => {
  expect(getHudBuildFingerprint({ buildId: 'build-123' })).toBe(
    'build:build-123'
  );
});

test('hud build fingerprint ignores missing, unknown, and development builds', () => {
  expect(getHudBuildFingerprint(null)).toBeNull();
  expect(getHudBuildFingerprint({})).toBeNull();
  expect(getHudBuildFingerprint({ buildId: 'unknown' })).toBeNull();
  expect(getHudBuildFingerprint({ buildId: 'development' })).toBeNull();
  expect(getHudBuildFingerprint({ commitSha: '' })).toBeNull();
});

test('hud reload decision captures initial fingerprint without reload', () => {
  expect(
    decideHudBuildReload({
      currentFingerprint: null,
      nextFingerprint: 'sha:abcdef1',
    })
  ).toEqual({
    nextFingerprint: 'sha:abcdef1',
    shouldReload: false,
  });
});

test('hud reload decision reloads when fingerprint changes', () => {
  expect(
    decideHudBuildReload({
      currentFingerprint: 'sha:abcdef1',
      nextFingerprint: 'sha:1234567',
    })
  ).toEqual({
    nextFingerprint: 'sha:1234567',
    shouldReload: true,
  });
});

test('hud reload decision keeps baseline on failed or empty polls', () => {
  expect(
    decideHudBuildReload({
      currentFingerprint: 'sha:abcdef1',
      nextFingerprint: null,
    })
  ).toEqual({
    nextFingerprint: 'sha:abcdef1',
    shouldReload: false,
  });
});

test('hud route path matches only the operator HUD surface', () => {
  expect(isHudRoutePath('/hud')).toBe(true);
  expect(isHudRoutePath('/hud/wiki')).toBe(true);
  expect(isHudRoutePath('/app/chat')).toBe(false);
  expect(isHudRoutePath('/desktop-auth')).toBe(false);
});

test('web build reload covers the OV app shell, not only the HUD', () => {
  expect(isWebBuildReloadPath('/hud')).toBe(true);
  expect(isWebBuildReloadPath('/app')).toBe(true);
  expect(isWebBuildReloadPath('/app/ov/chat')).toBe(true);
  expect(isWebBuildReloadPath('/application')).toBe(false);
  expect(isWebBuildReloadPath('/desktop-auth')).toBe(false);
  expect(isWebBuildReloadPath('/signin')).toBe(false);
});

const idleWindow = {
  isHud: false,
  visible: true,
  focused: false,
  audible: false,
  hasUnsentInput: false,
  workStateSafe: true,
  systemIdleSeconds: WEB_BUILD_RELOAD_IDLE_SECONDS,
};

test('app windows reload for a new web build only when nobody is using them', () => {
  expect(shouldReloadWindowForWebBuild(idleWindow)).toBe(true);
  // A full-screen window always holds focus; sustained idle still reloads it.
  expect(shouldReloadWindowForWebBuild({ ...idleWindow, focused: true })).toBe(
    true
  );
  expect(
    shouldReloadWindowForWebBuild({
      ...idleWindow,
      focused: true,
      systemIdleSeconds: 0,
    })
  ).toBe(false);
  expect(
    shouldReloadWindowForWebBuild({
      ...idleWindow,
      focused: true,
      systemIdleSeconds: 0,
      justFocused: true,
    })
  ).toBe(true);
  expect(
    shouldReloadWindowForWebBuild({
      ...idleWindow,
      systemIdleSeconds: WEB_BUILD_RELOAD_IDLE_SECONDS - 1,
    })
  ).toBe(false);
  expect(
    shouldReloadWindowForWebBuild({
      ...idleWindow,
      focused: true,
      visible: false,
      systemIdleSeconds: 0,
    })
  ).toBe(true);
});

test('web build reload never drops unsent text or interrupts audio', () => {
  for (const guard of [
    { hasUnsentInput: true },
    { audible: true },
    { workStateSafe: false },
  ]) {
    expect(
      shouldReloadWindowForWebBuild({
        ...idleWindow,
        visible: false,
        ...guard,
      })
    ).toBe(false);
    expect(
      shouldReloadWindowForWebBuild({ ...idleWindow, isHud: true, ...guard })
    ).toBe(false);
    expect(
      shouldReloadWindowForWebBuild({
        ...idleWindow,
        justFocused: true,
        ...guard,
      })
    ).toBe(false);
  }
  expect(
    shouldReloadWindowForWebBuild({
      ...idleWindow,
      isHud: true,
      focused: true,
      systemIdleSeconds: 0,
    })
  ).toBe(true);
});

test('unsent input probe detects composer text only', () => {
  const probe = (fields: Array<{ value?: string; textContent?: string }>) =>
    new Function('document', `return ${UNSENT_INPUT_PROBE};`)({
      querySelectorAll: () => fields,
    });
  expect(probe([])).toBe(false);
  expect(probe([{ value: '   ' }, { textContent: '\n' }])).toBe(false);
  expect(probe([{ value: 'draft reply' }])).toBe(true);
  expect(probe([{ textContent: 'rich draft' }])).toBe(true);
});

test('build fingerprint fetch reads build-info and fails closed', async () => {
  const calls: string[] = [];
  const ok = (async (url: URL) => {
    calls.push(url.toString());
    return new Response(JSON.stringify({ commitSha: 'abc1234' }));
  }) as unknown as typeof fetch;
  expect(await fetchHudBuildFingerprint('https://staging.jov.ie', ok)).toBe(
    'sha:abc1234'
  );
  expect(calls).toEqual(['https://staging.jov.ie/api/health/build-info']);
  const down = (async () =>
    new Response('', { status: 503 })) as unknown as typeof fetch;
  expect(await fetchHudBuildFingerprint('https://staging.jov.ie', down)).toBe(
    null
  );
  const offline = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;
  expect(
    await fetchHudBuildFingerprint('https://staging.jov.ie', offline)
  ).toBe(null);
});

const DEPLOY_SHA = '0123456789abcdef0123456789abcdef01234567';

test('build header on a fresh app response becomes a fingerprint (JOV-17313)', () => {
  expect(
    fingerprintFromCompletedResponse({
      fromCache: false,
      resourceType: 'xhr',
      responseHeaders: { 'X-Jovie-Build': [DEPLOY_SHA] },
    })
  ).toBe(`sha:${DEPLOY_SHA}`);
  expect(getHudBuildFingerprint({ commitSha: DEPLOY_SHA })).toBe(
    `sha:${DEPLOY_SHA}`
  );
});

test('cached, static and malformed build headers are ignored', () => {
  const headers = { 'x-jovie-build': DEPLOY_SHA };
  expect(
    fingerprintFromCompletedResponse({
      fromCache: true,
      resourceType: 'xhr',
      responseHeaders: headers,
    })
  ).toBe(null);
  expect(
    fingerprintFromCompletedResponse({
      resourceType: 'script',
      responseHeaders: headers,
    })
  ).toBe(null);
  expect(
    fingerprintFromCompletedResponse({
      resourceType: 'mainFrame',
      responseHeaders: { 'x-jovie-build': 'abc1234' },
    })
  ).toBe(null);
  expect(
    fingerprintFromCompletedResponse({
      resourceType: 'xhr',
      responseHeaders: {},
    })
  ).toBe(null);
});

test('header watcher reports each new build once', () => {
  const seen = createBuildHeaderWatcher();
  const response = (sha: string) => ({
    resourceType: 'xhr',
    responseHeaders: { 'x-jovie-build': sha },
  });
  expect(seen(response(DEPLOY_SHA))).toBe(`sha:${DEPLOY_SHA}`);
  expect(seen(response(DEPLOY_SHA))).toBe(null);
  const next = 'f'.repeat(40);
  expect(seen(response(next))).toBe(`sha:${next}`);
});

test('fallback build check runs at most hourly and never while idle', () => {
  const now = 10 * WEB_BUILD_CHECK_MIN_INTERVAL_MS;
  expect(shouldCheckWebBuild(null, 0, now)).toBe(true);
  expect(shouldCheckWebBuild(null, WEB_BUILD_ACTIVE_IDLE_SECONDS, now)).toBe(
    false
  );
  expect(
    shouldCheckWebBuild(now - WEB_BUILD_CHECK_MIN_INTERVAL_MS + 1, 0, now)
  ).toBe(false);
  expect(
    shouldCheckWebBuild(now - WEB_BUILD_CHECK_MIN_INTERVAL_MS, 0, now)
  ).toBe(true);
  expect(
    shouldCheckWebBuild(
      now - 2 * WEB_BUILD_CHECK_MIN_INTERVAL_MS,
      WEB_BUILD_ACTIVE_IDLE_SECONDS + 1,
      now
    )
  ).toBe(false);
});

test('deploy watch: boot read, one read per new header, hourly fallback only while active', () => {
  vi.useFakeTimers();
  try {
    let listener: ((details: object) => void) | undefined;
    let idleSeconds = 0;
    const pending = new Set<number>();
    const app = {
      power: { getSystemIdleTime: () => idleSeconds },
      pending,
      reload: vi.fn(),
      check: vi.fn(),
    };
    startWebBuildWatch(
      { onCompleted: (_filter, fn) => (listener = fn) },
      'https://jov.ie',
      app
    );
    expect(app.check).toHaveBeenCalledTimes(1);

    const response = (sha: string) => ({
      resourceType: 'xhr',
      responseHeaders: { 'x-jovie-build': sha },
    });
    listener?.(response(DEPLOY_SHA));
    listener?.(response(DEPLOY_SHA));
    expect(app.check).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(WEB_BUILD_CHECK_MIN_INTERVAL_MS - 1);
    expect(app.check).toHaveBeenCalledTimes(2);

    idleSeconds = WEB_BUILD_ACTIVE_IDLE_SECONDS;
    vi.advanceTimersByTime(WEB_BUILD_ACTIVITY_TICK_MS * 3);
    expect(app.check).toHaveBeenCalledTimes(2);

    idleSeconds = 0;
    vi.advanceTimersByTime(WEB_BUILD_ACTIVITY_TICK_MS);
    expect(app.check).toHaveBeenCalledTimes(3);

    pending.add(1);
    vi.advanceTimersByTime(WEB_BUILD_ACTIVITY_TICK_MS);
    expect(app.reload).toHaveBeenCalledTimes(1);
    expect(app.check).toHaveBeenCalledTimes(3);

    listener?.(response('f'.repeat(40)));
    expect(app.check).toHaveBeenCalledTimes(4);
  } finally {
    vi.useRealTimers();
  }
});
