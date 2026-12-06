import { writeFile } from 'node:fs/promises';
import type { Page, Request, Response, TestInfo } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';

type HomeRoute = 'chat' | 'dashboard' | 'start';
type Transport = 'document' | 'flight' | 'prefetch' | 'server-action';

interface NavigationRequest {
  route: HomeRoute;
  transport: Transport;
}

type NavigationEvent = NavigationRequest &
  (
    | { event: 'request' }
    | { event: 'response'; status: number; redirectTo?: HomeRoute }
  );

const MAX_EVENTS = 24;

export function observeHomeNavigation(page: Page) {
  const origin = new URL(page.url()).origin;
  let requests = new WeakMap<Request, NavigationRequest>();
  let events: NavigationEvent[] = [];
  let omittedEvents = 0;

  function routeFor(target: string, base = origin): HomeRoute | undefined {
    const url = URL.parse(target, base);
    if (url?.origin !== origin) return;
    if (url.pathname === APP_ROUTES.CHAT) return 'chat';
    if (url.pathname === APP_ROUTES.DASHBOARD) return 'dashboard';
    if (url.pathname === APP_ROUTES.START) return 'start';
  }

  function append(event: NavigationEvent) {
    // Retain the tail nearest the failure, including the final route transition.
    if (events.length === MAX_EVENTS) {
      events.shift();
      omittedEvents += 1;
    }
    events.push(event);
  }

  function onRequest(request: Request) {
    const route = routeFor(request.url());
    if (!route) return;
    try {
      // Playwright may not have a frame for a service-worker request.
      if (request.frame() !== page.mainFrame()) return;
    } catch {
      return;
    }
    const headers = request.headers();
    let transport: Transport;
    if (
      'next-router-prefetch' in headers ||
      'next-router-segment-prefetch' in headers ||
      /\bprefetch\b/i.test(
        `${headers.purpose ?? ''} ${headers['sec-purpose'] ?? ''}`
      )
    ) {
      transport = 'prefetch';
    } else if (request.isNavigationRequest()) {
      transport = 'document';
    } else if (headers.rsc === '1') {
      transport = 'flight';
    } else if (
      request.method() === 'POST' &&
      'next-action' in headers &&
      headers.accept === 'text/x-component'
    ) {
      transport = 'server-action';
    } else {
      return;
    }
    const entry = { route, transport };
    requests.set(request, entry);
    append({ event: 'request', ...entry });
  }

  function onResponse(response: Response) {
    const request = response.request();
    const entry = requests.get(request);
    if (!entry) return;
    const headers = response.headers();
    const redirect =
      headers.location ??
      headers['x-nextjs-redirect'] ??
      headers['x-action-redirect']?.split(';', 1)[0];
    const redirectTo = redirect && routeFor(redirect, request.url());
    append({
      event: 'response',
      ...entry,
      status: response.status(),
      ...(redirectTo ? { redirectTo } : {}),
    });
  }

  page.on('request', onRequest);
  page.on('response', onResponse);
  const snapshot = () => ({ events: [...events], omittedEvents });
  return {
    beginViewport() {
      requests = new WeakMap();
      events = [];
      omittedEvents = 0;
    },
    snapshot,
    async attachFailure(testInfo: TestInfo) {
      const path = testInfo.outputPath('home-navigation-provenance.json');
      await writeFile(path, JSON.stringify(snapshot()));
      await testInfo.attach('home-navigation-provenance', {
        path,
        contentType: 'application/json',
      });
    },
    dispose() {
      page.off('request', onRequest);
      page.off('response', onResponse);
    },
  };
}
