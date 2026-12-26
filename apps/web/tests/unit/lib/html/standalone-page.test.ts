import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderStandalonePage } from '@/lib/html/standalone-page';

describe('standalone Message', () => {
  it('escapes every field, limits links to this site and never executes user markup', () => {
    const html = renderStandalonePage({
      title: "You're subscribed",
      message: '<script>hello</script>',
      primary: { label: '<Open>', href: 'javascript:alert(1)' },
      secondary: { label: '"Back"', href: '//evil.invalid' },
      artist: {
        name: '</span>',
        handle: 'a/b',
        avatar: 'https://example.invalid/" onload="alert(1)',
      },
    });
    expect(html).toContain('You&#039;re subscribed');
    expect(html).toContain('&lt;script&gt;hello&lt;/script&gt;');
    expect(html).toContain('href="/a%2Fb"');
    expect(html).toContain('&lt;Open&gt;');
    expect(html).toContain('&quot;Back&quot;');
    expect(html).not.toMatch(/<script|javascript:|evil.invalid|onload="/);
  });
  it('keeps the same dark Inter layout with no app runtime', () => {
    const html = renderStandalonePage({
      title: 'This link is old',
      message: 'Sign up again for a new one',
    });
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('href="/message.css"');
    const css = readFileSync('public/message.css', 'utf8');
    expect(css).toContain('Inter-Latin.woff2');
    expect(css).toContain('#040506');
    expect(html).toContain('no-referrer');
    expect(html).not.toContain('<form');
  });
});
