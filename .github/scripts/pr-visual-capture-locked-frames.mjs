/**
 * Errors the capture browser causes itself inside a fully locked preview frame.
 *
 * `serviceWorkers: 'block'` makes Playwright run its own
 * `if (navigator.serviceWorker) …` line in every frame, and tracing adds
 * another script. A frame with `sandbox=""` refuses both and reports them as
 * errors of the page. The product cannot run script in such a frame, so when
 * its markup also holds none, these exact messages cannot come from the product.
 */
const LOCKED_FRAME_NOISE = {
  'page-error':
    "Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag.",
  'console-error':
    "Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed and the 'allow-scripts' permission is not set.",
};

function isLockedFrameNoise(failure) {
  const noise = Object.hasOwn(LOCKED_FRAME_NOISE, failure?.type)
    ? LOCKED_FRAME_NOISE[failure.type]
    : undefined;
  return noise !== undefined && failure.message === noise;
}

/** Runs in the page: true when every sandboxed frame is locked and script-free. */
export function everySandboxedFrameIsScriptFree() {
  const frames = [...document.querySelectorAll('iframe[sandbox]')];
  return (
    frames.length > 0 &&
    frames.every(frame => {
      if (frame.getAttribute('sandbox') !== '') return false;
      const markup = frame.getAttribute('srcdoc');
      if (markup === null) return false;
      const preview = new DOMParser().parseFromString(markup, 'text/html');
      return ![...preview.querySelectorAll('*')].some(
        node =>
          ['script', 'iframe', 'object', 'embed'].includes(node.localName) ||
          [...node.attributes].some(
            ({ name, value }) =>
              name.startsWith('on') || /^\s*javascript:/i.test(value)
          )
      );
    })
  );
}

/** Drops only that noise, and only when the page proves it is noise. */
export async function dropLockedFrameNoise(page, failures) {
  if (!failures.some(isLockedFrameNoise)) return failures;
  const proven = await page
    .evaluate(everySandboxedFrameIsScriptFree)
    .catch(() => false);
  return proven === true
    ? failures.filter(failure => !isLockedFrameNoise(failure))
    : failures;
}
