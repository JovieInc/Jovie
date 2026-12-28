import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  dropLockedFrameNoise,
  everySandboxedFrameIsScriptFree,
} from '../../../.github/scripts/pr-visual-capture-locked-frames.mjs';

const { JSDOM } = createRequire(
  new URL('../../../apps/web/package.json', import.meta.url)
)('jsdom');

const NOISE = [
  {
    type: 'page-error',
    message:
      "Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag.",
  },
  {
    type: 'console-error',
    message:
      "Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.",
  },
];
const REAL = [
  { type: 'page-error', message: 'x is not a function' },
  { type: 'http-5xx', status: 500, url: 'http://127.0.0.1/app' },
];

/** A page whose `evaluate` runs the check against real parsed markup. */
function pageWith(...frames) {
  const { window } = new JSDOM('<body></body>');
  for (const { sandbox, srcdoc } of frames) {
    const frame = window.document.createElement('iframe');
    if (sandbox !== undefined) frame.setAttribute('sandbox', sandbox);
    if (srcdoc !== undefined) frame.setAttribute('srcdoc', srcdoc);
    window.document.body.append(frame);
  }
  return {
    evaluate: async check =>
      new Function('document', 'DOMParser', `return (${check})()`)(
        window.document,
        window.DOMParser
      ),
  };
}

const SIGNATURE = {
  sandbox: '',
  srcdoc:
    '<!doctype html><head><base target="_blank"></head><body><a href="https://jov.ie/x"><img alt="" src="a.png"></a></body>',
};

describe('errors the capture browser causes in a locked preview', () => {
  it('drops them and keeps every other failure', async () => {
    const kept = await dropLockedFrameNoise(pageWith(SIGNATURE), [
      ...NOISE,
      ...REAL,
    ]);
    expect(kept).toEqual(REAL);
  });

  it.each([
    ['no sandboxed frame', []],
    ['an unlocked frame only', [{ srcdoc: '<p>hi</p>' }]],
    [
      'a frame that allows scripts',
      [{ ...SIGNATURE, sandbox: 'allow-scripts' }],
    ],
    ['a frame loaded from an address', [{ sandbox: '' }]],
    [
      'a script in the preview',
      [{ sandbox: '', srcdoc: '<script>1</script>' }],
    ],
    ['an inline handler', [{ sandbox: '', srcdoc: '<img onerror="x()">' }]],
    [
      'a script link',
      [{ sandbox: '', srcdoc: '<a href="javascript:x()">a</a>' }],
    ],
    ['a frame in the preview', [{ sandbox: '', srcdoc: '<iframe></iframe>' }]],
    [
      'one bad frame beside a good one',
      [SIGNATURE, { sandbox: 'allow-forms' }],
    ],
  ])('keeps failing the capture with %s', async (_, frames) => {
    expect(await dropLockedFrameNoise(pageWith(...frames), NOISE)).toEqual(
      NOISE
    );
  });

  it('keeps failing when the page cannot be read', async () => {
    const page = { evaluate: () => Promise.reject(new Error('closed')) };
    expect(await dropLockedFrameNoise(page, NOISE)).toEqual(NOISE);
  });

  it('never asks the page when there is nothing to drop', async () => {
    const page = {
      evaluate: () => {
        throw new Error('not needed');
      },
    };
    const near = [
      { type: 'console-error', message: NOISE[0].message },
      { type: 'page-error', message: `${NOISE[0].message} (app)` },
    ];
    expect(await dropLockedFrameNoise(page, near)).toEqual(near);
    expect(typeof everySandboxedFrameIsScriptFree).toBe('function');
  });
});
