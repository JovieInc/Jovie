import { expect, type Response } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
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
