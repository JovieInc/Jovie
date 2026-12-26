import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  compareShellGeometry,
  measureShellGeometry,
} from '../../../.github/scripts/pr-visual-shell-geometry.mjs';
import { evaluateShellGeometry } from '../../../.github/scripts/pr-visual-shell-geometry-gate.mjs';

const baseline = JSON.parse(
  readFileSync(
    new URL('../../invariants/shell-geometry.baseline.json', import.meta.url),
    'utf8'
  )
);

function screen(route, headerHeight = 48) {
  return {
    route,
    viewport: 'desktop',
    boxes: {
      sidebar: { x: 0, y: 0, width: 240, height: 900 },
      header: { x: 248, y: 0, width: 1192, height: headerHeight },
      title: { x: 260, y: 12, width: 48, height: 20 },
      content: { x: 248, y: headerHeight, width: 1192, height: 852 },
      primaryAction: null,
    },
    titleBaseline: 28,
  };
}

describe('shell title baselines', () => {
  it.each([true, false])(
    'classifies the measured title by the explicit large marker (%s)',
    async marked => {
      const title = {
        getClientRects: () => [{}],
        checkVisibility: () => true,
        getBoundingClientRect: () => ({
          x: 20,
          y: 56,
          width: 350,
          height: 40,
          right: 370,
          left: 20,
        }),
        getAttribute: key =>
          marked && key === 'data-shell-large-title' ? 'true' : null,
        insertBefore: () => {},
      };
      const frame = {
        ...title,
        querySelectorAll: selector =>
          selector.includes('settings-shell-content') ? [title] : [],
      };
      const page = {
        evaluate: (callback, selectors) =>
          runInNewContext(`(${callback.toString()})(selectors)`, {
            selectors,
            window: { innerWidth: 390 },
            NodeFilter: { SHOW_TEXT: 4 },
            document: {
              fonts: { ready: Promise.resolve() },
              querySelectorAll: () => [frame],
              createTreeWalker: () => ({
                nextNode: () => true,
                currentNode: { textContent: 'Settings', parentElement: title },
              }),
              createElement: () => ({
                style: {},
                getBoundingClientRect: () => ({ bottom: 86 }),
                remove: () => {},
              }),
            },
          }),
      };
      const measured = await measureShellGeometry(page);
      expect(measured.titleBaseline).toBe(marked ? null : 86);
      expect(measured.largeTitleBaseline).toBe(marked ? 86 : undefined);
    }
  );

  const report = screens => ({
    schema: 'jovie.shell-geometry/v1',
    enforcement: 'ratchet',
    ...compareShellGeometry(screens),
  });

  const phone = (route, baseline = 28) => ({
    ...screen(route, 44),
    viewport: 'mobile',
    titleBaseline: baseline,
  });
  const large = (route, baseline) => ({
    ...phone(route, null),
    largeTitleBaseline: baseline,
  });
  const checkTitles = (...screens) =>
    evaluateShellGeometry({ report: report(screens), baseline });

  it('keeps an unmarked low title in the bar comparison', () => {
    expect(
      checkTitles(phone('/app/chat'), phone('/app/settings', 86)).failures
    ).toEqual(['titleBaseline: 1 drift finding(s) > floor 0']);
  });

  it('rejects a misplaced unmarked title when the only peer is large', () => {
    expect(
      checkTitles(phone('/app/chat', 86), large('/app/settings', 86)).ok
    ).toBe(false);
  });

  it('rejects a marked desktop title even at the normal baseline', () => {
    expect(
      checkTitles(screen('/app/chat', 44), {
        ...large('/app/settings', 28),
        viewport: 'desktop',
      }).failures
    ).toEqual(['largeTitleBaseline: 1 drift finding(s) > floor 0']);
  });

  it('compares large titles to each other with the same one-pixel tolerance', () => {
    const check = y =>
      checkTitles(phone('/app/chat'), large('/app/a', 86), large('/app/b', y));
    expect(check(87).ok).toBe(true);
    expect(check(88).failures).toEqual([
      'largeTitleBaseline: 1 drift finding(s) > floor 0',
    ]);
  });

  it('rejects an unreadable marked heading', () => {
    expect(
      checkTitles(phone('/app/chat'), large('/app/settings', null)).ok
    ).toBe(false);
  });
});
