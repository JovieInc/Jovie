import { expect, type Response } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import type { MarketingRouteHealthTarget } from '@/data/marketing';
import { hasPublishedEngineeringStories } from '@/lib/engineering-publication';

export async function expectedMarketingDocumentPath(
  path: string,
  response: Response | null
): Promise<string> {
  if (path !== APP_ROUTES.ENGINEERING) return path;
  if (!response) throw new Error('Missing engineering document response');
  expect(response.status()).toBe(200);
  const from = response.request().redirectedFrom();
  if (await hasPublishedEngineeringStories()) {
    expect(from).toBeNull();
    return path;
  }
  if (!from) throw new Error('Empty engineering index did not redirect');
  expect(from.redirectedFrom()).toBeNull();
  expect(new URL(from.url()).pathname).toBe(path);
  expect((await from.response())?.status()).toBe(307);
  expect(response.url()).toBe(new URL(APP_ROUTES.CHANGELOG, from.url()).href);
  return APP_ROUTES.CHANGELOG;
}

export async function assertMarketingDocument(
  target: MarketingRouteHealthTarget,
  response: Response | null
): Promise<MarketingRouteHealthTarget> {
  const responseStatus = response?.status() ?? 0;
  if (target.expected === 'not-found') {
    expect(responseStatus, `${target.glob} must remain unpublished`).toBe(404);
  } else if (target.expected === 'page') {
    // An active manifest route must serve a real document; a 3xx landing or a
    // silent 404 both fail here so manifest and deploy can never drift apart.
    expect(responseStatus, `${target.glob} must serve a 200 document`).toBe(
      200
    );
  } else {
    expect(
      responseStatus,
      `${target.glob} has no document response`
    ).toBeLessThan(400);
  }
  return {
    ...target,
    path: await expectedMarketingDocumentPath(target.path, response),
  };
}
