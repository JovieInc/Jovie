import { describe, expect, it } from 'vitest';
import { sanitizeExtensionPageUrl } from '@/lib/extensions/page-url';

describe('sanitizeExtensionPageUrl', () => {
  it.each([
    [
      'HTTPS://name:password@EXAMPLE.com:443/releases/a%20b?key=hidden#draft',
      'https://example.com/releases/a%20b',
    ],
    ['http://localhost:8080/path?#', 'http://localhost:8080/path'],
    ['https://name@example.com', 'https://example.com/'],
    ['https://example.com/a%3Fb%23c', 'https://example.com/a%3Fb%23c'],
  ])('retains only the HTTP(S) scheme, host, port, and path', (value, href) => {
    expect(sanitizeExtensionPageUrl(value)?.href).toBe(href);
  });

  it.each([
    '',
    'not a URL',
    '/relative',
    '//example.com',
    'https:example.com',
    'https:///example.com',
    'https://example.com:99999/path',
    'https://bad host/path',
    'https://example.com\\foo',
    'javascript:alert(1)',
    'chrome://settings',
    'file:///tmp/file',
  ])('rejects %s', value => {
    expect(sanitizeExtensionPageUrl(value)).toBeNull();
  });
});
