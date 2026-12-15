export interface HudBuildInfo {
  readonly buildId?: unknown;
  readonly commitSha?: unknown;
}

export interface HudBuildReloadDecision {
  readonly nextFingerprint: string | null;
  readonly shouldReload: boolean;
}

const INVALID_BUILD_IDS = new Set(['unknown', 'development']);

function normalizedNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function getHudBuildFingerprint(buildInfo: unknown): string | null {
  if (buildInfo === null || typeof buildInfo !== 'object') return null;

  const record = buildInfo as HudBuildInfo;
  const commitSha = normalizedNonEmptyString(record.commitSha);
  if (commitSha) return `sha:${commitSha}`;

  const buildId = normalizedNonEmptyString(record.buildId);
  if (!buildId || INVALID_BUILD_IDS.has(buildId)) {
    return null;
  }

  return `build:${buildId}`;
}

/** Reads the deployed web build; any failure keeps the current build. */
export async function fetchHudBuildFingerprint(
  appUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  try {
    const response = await fetchImpl(new URL('/api/health/build-info', appUrl), {
      headers: { 'cache-control': 'no-cache', pragma: 'no-cache' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    return getHudBuildFingerprint(await response.json());
  } catch {
    return null;
  }
}

/**
 * The web server stamps its commit on every response (next.config.js), so the
 * app learns the deployed build from requests it already makes and needs no
 * poll. An idle app makes no requests and so runs no checks. The old 60s
 * build-info poll cost about 43K requests a month per open app (JOV-17313).
 */
export const BUILD_FINGERPRINT_HEADER = 'x-jovie-build';

/**
 * Only fresh page and API responses count. A cached response (browser cache,
 * or a hashed static file the CDN kept across deploys) can carry an older
 * deploy's header and would flip the app back and forth between builds.
 */
const BUILD_HEADER_RESOURCE_TYPES = new Set(['mainFrame', 'subFrame', 'xhr']);

/** Fingerprint from a completed response, in getHudBuildFingerprint's form. */
export function fingerprintFromCompletedResponse(details: {
  readonly fromCache?: boolean;
  readonly resourceType?: string;
  readonly responseHeaders?: Record<string, string | string[] | undefined>;
}): string | null {
  if (details.fromCache) return null;
  if (!BUILD_HEADER_RESOURCE_TYPES.has(details.resourceType ?? '')) return null;
  for (const [key, value] of Object.entries(details.responseHeaders ?? {})) {
    if (key.toLowerCase() !== BUILD_FINGERPRINT_HEADER) continue;
    const sha = (Array.isArray(value) ? value[0] : value)?.trim();
    return sha && /^[0-9a-f]{40}$/.test(sha) ? `sha:${sha}` : null;
  }
  return null;
}

/**
 * Returns a header reader that yields a build fingerprint only when the value
 * seen on app responses changes, so a header that disagrees with build-info
 * costs one build-info read, not one per response.
 */
export function createBuildHeaderWatcher(): (
  details: Parameters<typeof fingerprintFromCompletedResponse>[0]
) => string | null {
  let lastSeen: string | null = null;
  return details => {
    const fingerprint = fingerprintFromCompletedResponse(details);
    if (!fingerprint || fingerprint === lastSeen) return null;
    lastSeen = fingerprint;
    return fingerprint;
  };
}

/** Calls onBuild once per new build header on fresh app responses. */
export function watchBuildHeader(
  webRequest: {
    onCompleted(
      filter: { urls: string[] },
      listener: (
        details: Parameters<typeof fingerprintFromCompletedResponse>[0]
      ) => void
    ): void;
  },
  origin: string,
  onBuild: (fingerprint: string) => void
): void {
  const seen = createBuildHeaderWatcher();
  webRequest.onCompleted({ urls: [`${origin}/*`] }, details => {
    const fingerprint = seen(details);
    if (fingerprint) onBuild(fingerprint);
  });
}

/**
 * Fallback for a server that sends no build header: read build-info at most
 * hourly, and only while the person is active.
 */
export const WEB_BUILD_CHECK_MIN_INTERVAL_MS = 60 * 60 * 1000;
/** Keyboard/mouse idle beyond this means nobody is using the app. */
export const WEB_BUILD_ACTIVE_IDLE_SECONDS = 10 * 60;
/** Local tick; it touches the network only when shouldCheckWebBuild allows. */
export const WEB_BUILD_ACTIVITY_TICK_MS = 5 * 60 * 1000;

export function shouldCheckWebBuild(
  lastCheckMs: number | null,
  systemIdleSeconds: number,
  nowMs: number = Date.now()
): boolean {
  if (systemIdleSeconds >= WEB_BUILD_ACTIVE_IDLE_SECONDS) return false;
  if (lastCheckMs === null) return true;
  return nowMs - lastCheckMs >= WEB_BUILD_CHECK_MIN_INTERVAL_MS;
}

/**
 * Deploy watch for the desktop main process (JOV-17313): the build id rides on
 * app responses; build-info is read on a change, or at most hourly while the
 * person is active. Pending reloads retry on the same local tick. Starts
 * with one boot check.
 */
export function startWebBuildWatch(
  webRequest: Parameters<typeof watchBuildHeader>[0],
  origin: string,
  app: {
    readonly power: { getSystemIdleTime(): number };
    readonly pending: { readonly size: number };
    readonly reload: () => unknown;
    readonly check: () => void;
  }
): void {
  app.check();
  let lastCheckMs: number | null = null;
  const interval = setInterval(() => {
    if (app.pending.size > 0) {
      void app.reload();
    } else if (
      shouldCheckWebBuild(lastCheckMs, app.power.getSystemIdleTime())
    ) {
      lastCheckMs = Date.now();
      app.check();
    }
  }, WEB_BUILD_ACTIVITY_TICK_MS);
  interval.unref?.();
  // The watcher reports each header value once; a new one means a deploy
  // (or the first response after boot), so read build-info to confirm it.
  watchBuildHeader(webRequest, origin, () => {
    lastCheckMs = Date.now();
    app.check();
  });
}

export function decideHudBuildReload(input: {
  readonly currentFingerprint: string | null;
  readonly nextFingerprint: string | null;
}): HudBuildReloadDecision {
  if (!input.nextFingerprint) {
    return {
      nextFingerprint: input.currentFingerprint,
      shouldReload: false,
    };
  }

  if (!input.currentFingerprint) {
    return {
      nextFingerprint: input.nextFingerprint,
      shouldReload: false,
    };
  }

  return {
    nextFingerprint: input.nextFingerprint,
    shouldReload: input.nextFingerprint !== input.currentFingerprint,
  };
}

export function isHudRoutePath(pathname: string): boolean {
  return pathname === '/hud' || pathname.startsWith('/hud/');
}

/**
 * Hosted surfaces that pick up a new web deploy by reloading in place. The
 * Ovie door opens the OV shell under /app (PR #18574), so /hud alone left the
 * Mac app pinned to whichever web build it first loaded.
 */
export function isWebBuildReloadPath(pathname: string): boolean {
  return (
    isHudRoutePath(pathname) ||
    pathname === '/app' ||
    pathname.startsWith('/app/')
  );
}

/** Keyboard/mouse idle time before a visible app window may reload. */
export const WEB_BUILD_RELOAD_IDLE_SECONDS = 10 * 60;

export interface WebBuildReloadWindowState {
  readonly isHud: boolean;
  readonly visible: boolean;
  readonly focused: boolean;
  readonly audible: boolean;
  readonly hasUnsentInput: boolean;
  readonly workStateSafe: boolean;
  readonly systemIdleSeconds: number;
  /** The person just switched back to this window; nothing is in flight. */
  readonly justFocused?: boolean;
}

/**
 * Every surface requires fresh idle work evidence. Eligible HUD/hidden windows
 * can then reload immediately. A visible app window reloads when the person
 * switches back to it, or after sustained keyboard/mouse idle, focused or not,
 * so a full-screen window that always holds focus still picks up new builds.
 * Routes without a work owner stay unknown and cannot reload unattended.
 */
export function shouldReloadWindowForWebBuild(
  input: WebBuildReloadWindowState
): boolean {
  if (!input.workStateSafe || input.audible || input.hasUnsentInput) return false;
  if (input.isHud || !input.visible || input.justFocused) return true;
  return input.systemIdleSeconds >= WEB_BUILD_RELOAD_IDLE_SECONDS;
}

/**
 * Renderer probe: true when a composer (textarea or contenteditable) holds
 * text. Reloading or restarting would silently drop it.
 */
export const UNSENT_INPUT_PROBE = `(() => {
  const fields = document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""]');
  return Array.from(fields).some(field => {
    const text = typeof field.value === 'string' ? field.value : field.textContent;
    return typeof text === 'string' && text.trim().length > 0;
  });
})()`;

/** Read typed work and draft evidence in the same renderer turn. */
export const SESSION_WORK_PROBE = `(() => ({
  snapshot: globalThis.electronAPI?.getWorkState?.() ?? null,
  hasUnsentInput: ${UNSENT_INPUT_PROBE}
}))()`;
