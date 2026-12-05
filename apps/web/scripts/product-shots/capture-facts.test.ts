import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEV_CHROME_SELECTORS,
  devChromeFailure,
  readCaptureFacts,
  scanCaptureFacts,
  scanDevChrome,
} from './capture-facts';

interface FakeEl {
  rect: { left: number; top: number; width: number; height: number };
  fontSize: string;
  text: string;
  textOverflow?: string;
  overflowX?: string;
  scrollWidth?: number;
  clientWidth?: number;
  lineClamp?: string;
  scrollHeight?: number;
  clientHeight?: number;
  display?: string;
  allowTruncation?: boolean;
  testId?: string;
}

function stubDom(
  elements: FakeEl[],
  present: readonly string[] = [],
  buildId?: string
) {
  const nodes = elements.map(el => ({
    tagName: 'SPAN',
    textContent: el.text,
    childNodes: [{ nodeType: 3, textContent: el.text }],
    scrollWidth: el.scrollWidth ?? el.rect.width,
    clientWidth: el.clientWidth ?? el.rect.width,
    scrollHeight: el.scrollHeight ?? el.rect.height,
    clientHeight: el.clientHeight ?? el.rect.height,
    getBoundingClientRect: () => el.rect,
    getAttribute: (name: string) =>
      name === 'data-testid' ? (el.testId ?? null) : null,
    closest: () => (el.allowTruncation ? {} : null),
    style: {
      display: el.display ?? 'block',
      visibility: 'visible',
      fontSize: el.fontSize,
      textOverflow: el.textOverflow ?? 'clip',
      overflowX: el.overflowX ?? 'visible',
      webkitLineClamp: el.lineClamp ?? 'none',
      getPropertyValue: () => el.lineClamp ?? 'none',
    },
  }));
  vi.stubGlobal('document', {
    querySelectorAll: () => nodes,
    querySelector: (selector: string) =>
      present.includes(selector) ? {} : null,
  });
  vi.stubGlobal('window', {
    scrollX: 0,
    scrollY: 0,
    __NEXT_DATA__: buildId ? { buildId } : undefined,
    getComputedStyle: (node: { style: unknown }) => node.style,
  });
}

const CLIP = { x: 0, y: 0, width: 400, height: 200 };
const args = { selectors: [], clip: CLIP };
const row = { left: 10, top: 10, width: 100, height: 20 };

afterEach(() => vi.unstubAllGlobals());

describe('scanDevChrome', () => {
  it('finds the build indicator and dev-tools button that CSS hiding used to cover up', () => {
    stubDom(
      [],
      ['[data-nextjs-build-indicator]', '[data-nextjs-dev-tools-button]']
    );
    const scan = scanDevChrome({ selectors: DEV_CHROME_SELECTORS, clip: CLIP });
    expect(scan.hits).toEqual([
      '[data-nextjs-dev-tools-button]',
      '[data-nextjs-build-indicator]',
    ]);
    expect(devChromeFailure('shot', scan)).toContain('production build');
  });

  it('fails a development build id and passes a clean production page', () => {
    stubDom([], [], 'development');
    expect(
      devChromeFailure(
        'shot',
        scanDevChrome({ selectors: DEV_CHROME_SELECTORS, clip: CLIP })
      )
    ).toContain('development build id');
    stubDom([], [], 'abc123');
    expect(
      devChromeFailure(
        'shot',
        scanDevChrome({ selectors: DEV_CHROME_SELECTORS, clip: CLIP })
      )
    ).toBeNull();
  });

  it('covers the selectors the capture report listed as missed', () => {
    for (const missed of [
      'nextjs-portal',
      '[data-nextjs-build-indicator]',
      '[data-nextjs-dev-tools-button]',
      '#nextjs-dev-tools-menu',
      '[data-sonner-toaster] > *',
    ]) {
      expect(DEV_CHROME_SELECTORS).toContain(missed);
    }
  });
});

describe('scanCaptureFacts', () => {
  it('reports the smallest text size inside the clip only', () => {
    stubDom([
      { rect: row, fontSize: '14px', text: 'Release' },
      { rect: { ...row, top: 40 }, fontSize: '10px', text: 'Meta' },
      { rect: { ...row, top: 900 }, fontSize: '8px', text: 'Outside the crop' },
    ]);
    expect(scanCaptureFacts(args)).toEqual({ minTextPx: 10, truncated: [] });
  });

  it('flags an ellipsized row whose content overflows (deliberate red)', () => {
    stubDom([
      {
        rect: row,
        fontSize: '14px',
        text: 'A very long release title that does not fit',
        textOverflow: 'ellipsis',
        overflowX: 'hidden',
        scrollWidth: 240,
        clientWidth: 100,
        testId: 'row-title',
      },
    ]);
    expect(scanCaptureFacts(args).truncated).toEqual([
      '[data-testid="row-title"]',
    ]);
  });

  it('flags a line clamp that cuts text and skips tagged or fitting elements', () => {
    stubDom([
      {
        rect: row,
        fontSize: '14px',
        text: 'Clamped copy',
        lineClamp: '2',
        scrollHeight: 60,
        clientHeight: 40,
      },
      {
        rect: { ...row, top: 40 },
        fontSize: '14px',
        text: 'Deliberate',
        textOverflow: 'ellipsis',
        scrollWidth: 300,
        clientWidth: 100,
        allowTruncation: true,
      },
      {
        rect: { ...row, top: 70 },
        fontSize: '14px',
        text: 'Fits',
        textOverflow: 'ellipsis',
        overflowX: 'hidden',
      },
    ]);
    expect(scanCaptureFacts(args).truncated).toEqual(['span: Clamped copy']);
  });

  it('readCaptureFacts throws when text is truncated', async () => {
    stubDom([
      {
        rect: row,
        fontSize: '14px',
        text: 'Cut',
        textOverflow: 'ellipsis',
        scrollWidth: 300,
        clientWidth: 100,
      },
    ]);
    const page = {
      evaluate: async (fn: (a: typeof args) => unknown, a: typeof args) =>
        fn(a),
    };
    await expect(readCaptureFacts(page as never, 'shot', CLIP)).rejects.toThrow(
      'truncated'
    );
  });
});
