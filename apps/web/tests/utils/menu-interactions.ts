import { afterAll, beforeAll } from 'vitest';

// jsdom lacks the pointer and scrolling APIs used by Radix Select.
export function setupMenuInteractions() {
  const methods = [
    'hasPointerCapture',
    'releasePointerCapture',
    'setPointerCapture',
    'scrollIntoView',
  ] as const;
  const missing = methods.filter(method => !Element.prototype[method]);
  beforeAll(() => {
    for (const method of missing) {
      Object.defineProperty(Element.prototype, method, {
        configurable: true,
        value: () => false,
      });
    }
  });
  afterAll(() => {
    for (const method of missing)
      Reflect.deleteProperty(Element.prototype, method);
  });
}
