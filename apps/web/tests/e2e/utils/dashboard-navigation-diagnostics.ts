import type { Request } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';

export const MAX_NAVIGATION_EVENTS = 32;

const knownPaths = new Set<string>(
  Object.values(APP_ROUTES).map(
    path => new URL(path, 'https://routes.invalid').pathname
  )
);

/** A changed URL is not proof that the clicked destination was reached. */
export function reachedSidebarDestination(
  actual: URL,
  href: string,
  origin: string
): boolean {
  const expected = new URL(href, origin);
  if (
    expected.origin !== origin ||
    actual.origin !== origin ||
    actual.pathname !== expected.pathname
  ) {
    return false;
  }
  // A destination may retain unrelated filter/sort state. Required keys must
  // retain their exact values and multiplicity; an extra tab cannot pass.
  return [...new Set(expected.searchParams.keys())].every(key => {
    const required = expected.searchParams.getAll(key);
    const observed = actual.searchParams.getAll(key);
    return (
      required.length === observed.length &&
      required.every((value, index) => observed[index] === value)
    );
  });
}

/** Only static route names may enter logs; dynamic segments may identify users. */
export function navigationDiagnosticPath(
  rawUrl: string,
  origin: string
): string {
  try {
    const url = new URL(rawUrl, origin);
    if (url.origin !== origin) return 'outside-origin';
    if (knownPaths.has(url.pathname)) return url.pathname;
    for (const prefix of [
      APP_ROUTES.DASHBOARD,
      APP_ROUTES.START,
      '/api/auth',
      '/auth',
    ]) {
      if (url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)) {
        return `${prefix}/[redacted]`;
      }
    }
    return '[redacted]';
  } catch {
    return 'unavailable';
  }
}

type RequestEvent = 'request' | 'response' | 'finished' | 'failed';
type DiagnosticMethod =
  | 'GET'
  | 'POST'
  | 'PUT'
  | 'PATCH'
  | 'DELETE'
  | 'HEAD'
  | 'OPTIONS'
  | 'other';

export interface NavigationEvent {
  readonly event: RequestEvent | 'route';
  readonly path: string;
  readonly request?: number;
  readonly method?: DiagnosticMethod;
  readonly resource?: 'document' | 'fetch' | 'xhr' | 'other';
  /** Query-key presence only; no RSC token or other query value is recorded. */
  readonly rscQuery?: boolean;
  readonly status?: number;
  readonly failure?: 'aborted' | 'timeout' | 'other';
  readonly durationMs?: number;
}

function relevantRequest(url: URL, origin: string): boolean {
  return (
    url.origin === origin &&
    [
      APP_ROUTES.DASHBOARD,
      APP_ROUTES.START,
      '/api/auth',
      '/auth',
      APP_ROUTES.SIGNIN,
      APP_ROUTES.SIGNIN_HYPHEN,
    ].some(
      prefix => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)
    )
  );
}

function diagnosticMethod(method: string): DiagnosticMethod {
  switch (method) {
    case 'GET':
    case 'POST':
    case 'PUT':
    case 'PATCH':
    case 'DELETE':
    case 'HEAD':
    case 'OPTIONS':
      return method;
    default:
      return 'other';
  }
}

/** Per-click, bounded metadata only: never headers, cookies, bodies or identity. */
export function createNavigationDiagnostics(origin: string) {
  const events: NavigationEvent[] = [];
  const requestIds = new WeakMap<Request, number>();
  let nextRequestId = 0;
  let dropped = 0;

  function add(event: NavigationEvent) {
    if (events.length >= MAX_NAVIGATION_EVENTS) {
      dropped += 1;
      return;
    }
    events.push(event);
  }

  return {
    recordRequest(event: RequestEvent, request: Request, status?: number) {
      let url: URL;
      try {
        url = new URL(request.url());
      } catch {
        return;
      }
      if (!relevantRequest(url, origin)) return;
      if (events.length >= MAX_NAVIGATION_EVENTS) {
        dropped += 1;
        return;
      }
      let requestId = requestIds.get(request);
      if (requestId === undefined) {
        requestId = nextRequestId++;
        requestIds.set(request, requestId);
      }
      const resource = request.resourceType();
      const failure =
        event === 'failed' ? (request.failure()?.errorText ?? '') : '';
      const duration =
        event === 'finished' || event === 'failed'
          ? request.timing().responseEnd
          : -1;
      add({
        event,
        path: navigationDiagnosticPath(url.href, origin),
        request: requestId,
        method: diagnosticMethod(request.method()),
        resource:
          resource === 'document' || resource === 'fetch' || resource === 'xhr'
            ? resource
            : 'other',
        rscQuery: url.searchParams.has('_rsc'),
        ...(event === 'response' &&
        Number.isInteger(status) &&
        status !== undefined &&
        status >= 100 &&
        status <= 599
          ? { status }
          : {}),
        ...(event === 'failed'
          ? {
              failure: /abort/i.test(failure)
                ? ('aborted' as const)
                : /timed?[_ -]?out/i.test(failure)
                  ? ('timeout' as const)
                  : ('other' as const),
            }
          : {}),
        ...(Number.isFinite(duration) && duration >= 0
          ? { durationMs: Math.round(duration) }
          : {}),
      });
    },
    recordRoute(rawUrl: string) {
      add({ event: 'route', path: navigationDiagnosticPath(rawUrl, origin) });
    },
    snapshot() {
      return { events: [...events], dropped };
    },
  };
}

/** This function also runs in the page, so it closes over no Node state. */
export function readNavigationShellState(selector: string) {
  const link = document.querySelector(selector);
  return {
    shell: document.querySelector('[data-auth-email-code-step]')
      ? 'auth-form'
      : document.querySelector('[data-app-shell-frame]')
        ? 'shell'
        : document.querySelector('[data-app-shell-placeholder]')
          ? 'placeholder'
          : 'absent',
    shellFrames: Math.min(
      document.querySelectorAll('[data-app-shell-frame]').length,
      5
    ),
    activeLinks: Math.min(
      document.querySelectorAll(
        '[data-navigation-item-id][aria-current="page"]'
      ).length,
      5
    ),
    linkPresent: link !== null,
    // Pointer-down also sets pending: these are paint observations, not click proof.
    pending: link?.getAttribute('data-navigation-pending') === 'true',
    busy: link?.getAttribute('aria-busy') === 'true',
    disabled: link?.getAttribute('aria-disabled') === 'true',
    active: link?.getAttribute('aria-current') === 'page',
  };
}
