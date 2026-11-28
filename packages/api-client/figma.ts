import { createApiClient } from './client.ts';
import { hashCredential } from './store.ts';

export function figmaImageExportUrl(fileKey: string, nodes: string[]): string {
  const url = new URL(
    `https://api.figma.com/v1/images/${encodeURIComponent(fileKey)}`
  );
  url.search = new URLSearchParams({
    ids: nodes.join(','),
    format: 'png',
    scale: '1',
  }).toString();
  return url.href;
}

export function createFigmaClient(token: string) {
  return createApiClient({
    provider: 'figma',
    credential: hashCredential('figma', token),
    fetch: (url, options) => fetch(url, { ...options, redirect: 'error' }),
    authorize: headers => headers.set('X-Figma-Token', token),
  });
}
