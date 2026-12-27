import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { BASE_URL } from '@/constants/domains';

const WEB_ROOT = join(__dirname, '../../../..');
const routes = readdirSync(join(WEB_ROOT, 'app'), { recursive: true })
  .map(String)
  .filter(file => /(^|\/)(page|route)\.tsx?$/.test(file))
  .map(file =>
    file
      .split('/')
      .slice(0, -1)
      .filter(segment => !segment.startsWith('(') && !segment.startsWith('@'))
  );

export function assertTemplateLinks(message: { html: string; text: string }) {
  const links = [
    ...Array.from(message.html.matchAll(/href="([^"]+)"/g), match => match[1]),
    ...(message.text.match(/https?:\/\/[^\s<>)]+/g) ?? []),
  ];
  for (const link of new Set(links)) {
    const url = new URL(link.replace(/[.,]+$/, ''));
    if (url.protocol === 'mailto:') continue;
    expect(url.protocol).toBe('https:');
    if (url.origin !== new URL(BASE_URL).origin) continue;
    const path = url.pathname.split('/').filter(Boolean);
    // A public profile wildcard must never validate a missing application route.
    const found = routes.some(
      route =>
        route.length === path.length &&
        route.every(
          (segment, i) =>
            segment === path[i] ||
            (segment.startsWith('[') &&
              !(i === 0 && ['app', 'api', 'claim'].includes(path[i])))
        )
    );
    expect(found, url.pathname).toBe(true);
  }
}
