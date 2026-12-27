import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RECORDED_ROUTES } from '@/lib/privacy/recorded-address';

const APP_ROOT = path.resolve(__dirname, '../../../app');

/** Every page or handler path outside /api and /app, route groups flattened. */
function routePaths(dir: string, segments: readonly string[] = []): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (!entry.isDirectory()) {
      return /^(page|route)\.tsx?$/.test(entry.name)
        ? [`/${segments.join('/')}`]
        : [];
    }
    if (/^[_@]|^\(\.+\)/.test(entry.name)) return [];
    // /api renders no page, and every /app page needs sign-in.
    if (segments.length === 0 && ['api', 'app'].includes(entry.name)) return [];
    const isGroup = /^\(.*\)$/.test(entry.name);
    return routePaths(
      path.join(dir, entry.name),
      isGroup ? segments : [...segments, entry.name]
    );
  });
}

/** A literal route next to a redacted one would otherwise be read as a code. */
function sharesRedactedShape(route: string): boolean {
  const segments = route.split('/').filter(Boolean);
  return Object.entries(RECORDED_ROUTES).some(([pattern, rule]) => {
    const parts = pattern.split('/').filter(Boolean);
    return (
      rule === 'redact' &&
      parts.length <= segments.length &&
      parts.every((part, i) => part.startsWith('[') || part === segments[i])
    );
  });
}

export function unhandledRoutes(routes: readonly string[]): string[] {
  return routes.filter(
    route =>
      !(route in RECORDED_ROUTES) &&
      (route.includes('[') || sharesRedactedShape(route))
  );
}

describe('recorded address route registry', () => {
  const routes = [...new Set(routePaths(APP_ROOT))];

  it('has a decision for every route with a value in its address', () => {
    // Missing a route? Add it to RECORDED_ROUTES in
    // lib/privacy/recorded-address.ts: `redact` if the value opens anything
    // without signing in, `keep` only if the address is public.
    expect(unhandledRoutes(routes)).toEqual([]);
  });

  it('fails for a new page with a private code in its address', () => {
    expect(unhandledRoutes([...routes, '/backstage/[token]'])).toEqual([
      '/backstage/[token]',
    ]);
    expect(unhandledRoutes([...routes, '/drop/help'])).toEqual(['/drop/help']);
  });

  it('lists no route that no longer exists', () => {
    expect(
      Object.keys(RECORDED_ROUTES).filter(route => !routes.includes(route))
    ).toEqual([]);
  });

  it('never keeps a value named as a token, code or secret', () => {
    expect(
      Object.entries(RECORDED_ROUTES).filter(
        ([route, rule]) =>
          rule === 'keep' && /\[[^\]]*(token|code|secret|key)\]/i.test(route)
      )
    ).toEqual([]);
  });
});
