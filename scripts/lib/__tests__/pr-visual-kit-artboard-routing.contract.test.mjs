import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const KIT_VIEW = 'apps/web/app/app/(shell)/library/kit-artboard';
const LIBRARY_PAGE = 'apps/web/app/app/(shell)/library/page.tsx';
const ROUTE = '/renders/surfaces/library-kit-artboard';

describe('kit artboard capture routing (JOV-17677)', () => {
  it('captures the kit artboard when the Work route and the kit view change together', () => {
    expect(
      routeChangedFiles([
        LIBRARY_PAGE,
        `${KIT_VIEW}/KitArtboardView.tsx`,
        'apps/web/lib/kits/kit-flag.ts',
      ])
    ).toMatchObject({ routes: [ROUTE], review_status: 'advisory' });
  });

  it('routes the view server files to the kit capture', () => {
    for (const file of [
      'apps/web/lib/kits/kit-artboard.server.ts',
      'apps/web/lib/kits/kit-library.server.ts',
      `${KIT_VIEW}/KitElementStrip.tsx`,
    ]) {
      expect(routeChangedFiles([file]).routes).toEqual([ROUTE]);
    }
  });

  it('does not credit the Work route alone to the kit capture', () => {
    expect(routeChangedFiles([LIBRARY_PAGE]).routes).not.toContain(ROUTE);
  });
});
