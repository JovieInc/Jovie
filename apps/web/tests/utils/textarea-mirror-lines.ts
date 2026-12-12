import { vi } from 'vitest';

/**
 * jsdom has no layout, so the composer's hidden autosize mirror always
 * measures 0px and every draft reads as one line. This gives the mirror one
 * 24px line per newline-separated line (plus its 2px padding), enough for
 * pill-versus-card tests. Returns a restore function.
 */
export function mockTextareaMirrorLines() {
  return vi
    .spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
    .mockImplementation(function (this: HTMLElement) {
      const lines = (this.textContent ?? '').split('\n').length;
      return lines * 24 + 2;
    }).mockRestore;
}
