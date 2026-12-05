import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FOUNDER_DEMO_DASHBOARD_DATA } from '@/features/demo/mock-dashboard-data';

/** Real third-party artists that must never be the demo account on a showcase. */
const REAL_ARTIST_DENYLIST = ['Calvin Harris'] as const;

describe('demo showcase real-artist denylist', () => {
  it('keeps the founder demo account free of real third-party artists', () => {
    const serialized = JSON.stringify(FOUNDER_DEMO_DASHBOARD_DATA);
    for (const name of REAL_ARTIST_DENYLIST) {
      expect(serialized).not.toContain(name);
    }
  });

  it('renders the analytics showcase under the founder account, not a real artist', () => {
    const source = readFileSync(
      resolve(
        __dirname,
        '../../../components/features/demo/DemoShowcaseSurface.tsx'
      ),
      'utf8'
    );
    const start = source.indexOf("case 'analytics':");
    const block = source.slice(start, source.indexOf("case 'earnings':"));
    expect(block).toContain('FOUNDER_DEMO_DASHBOARD_DATA');
  });
});
