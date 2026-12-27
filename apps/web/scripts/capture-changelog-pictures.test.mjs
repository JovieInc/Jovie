import { afterEach, expect, it, vi } from 'vitest';
import { captureStory } from './capture-changelog-pictures.mjs';

const shot = {
  story: 'test--offer',
  readyText: 'Offer',
  clip: { x: 0, y: 0, width: 160, height: 90 },
};
const inter = { familyName: 'Inter', isCustomFont: true, glyphCount: 5 };

function fixture(fonts, ready) {
  const add = vi.fn();
  vi.stubGlobal(
    'FontFace',
    class {
      constructor(family) {
        this.family = family;
      }
      async load() {
        return this;
      }
    }
  );
  const label = document.createElement('span');
  label.textContent = 'Offer';
  label.getBoundingClientRect = () => new DOMRect(10, 10, 50, 20);
  vi.stubGlobal('document', {
    fonts: { add, ready },
    documentElement: document.createElement('html'),
    querySelectorAll: () => [label],
  });
  const send = vi.fn(
    async command =>
      ({
        'DOM.getDocument': { root: { nodeId: 1 } },
        'DOM.querySelectorAll': { nodeIds: [2] },
        'CSS.getPlatformFontsForNode': { fonts },
      })[command]
  );
  const page = {
    route: vi.fn(),
    goto: vi.fn(),
    locator: () => ({
      getByText: () => ({ first: () => ({ waitFor: vi.fn() }) }),
    }),
    evaluate: (fn, args) => fn(args),
    context: () => ({ newCDPSession: async () => ({ send }) }),
    screenshot: vi.fn(),
  };
  return { page, add, send };
}

afterEach(() => vi.unstubAllGlobals());

it('waits for both bundled faces and the font set before inspecting glyphs and capturing', async () => {
  const ready = Promise.withResolvers();
  const { page, add, send } = fixture([inter], ready.promise);
  const result = captureStory(page, shot);
  await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(2));
  expect(add.mock.calls.map(([face]) => face.family)).toEqual([
    'Inter Variable',
    'Satoshi',
  ]);
  expect(send).not.toHaveBeenCalled();
  expect(page.screenshot).not.toHaveBeenCalled();
  ready.resolve();
  expect((await result).fonts).toEqual(['Inter']);
  expect(page.screenshot).toHaveBeenCalledWith({
    clip: shot.clip,
    animations: 'disabled',
  });
});

it('stops before taking the picture if even one glyph falls back', async () => {
  const { page } = fixture(
    [inter, { familyName: 'Open Sans', isCustomFont: false, glyphCount: 1 }],
    Promise.resolve()
  );
  await expect(captureStory(page, shot)).rejects.toThrow(
    /fallback changelog fonts/
  );
  expect(page.screenshot).not.toHaveBeenCalled();
});
