import { describe, expect, it } from 'vitest';

import { EMAIL_THEME } from '@/lib/email/theme';
import { buildEmailSignature } from '@/lib/email-signature/build-signature';

describe('buildEmailSignature', () => {
  it('renders name, handle link, and default Jovie footer', () => {
    const { html, text } = buildEmailSignature({
      name: 'Deadmau5',
      handle: 'deadmau5',
    });

    expect(html).toContain('Deadmau5');
    expect(html).toContain('jov.ie/deadmau5');
    expect(html).toContain('Get yours at');
    expect(text).toContain('Deadmau5');
    expect(text).toContain('jov.ie/deadmau5');
    expect(text).toContain('Get yours at');
  });

  it('HTML-escapes interpolated values', () => {
    const { html } = buildEmailSignature({
      name: '<script>alert(1)</script>',
      handle: 'safe',
      tagline: `Quote"ed & 'test'`,
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&amp;');
    expect(html).toContain('&quot;');
    expect(html).toContain('&#39;');
  });

  it('drops http:// and data: avatar URLs but keeps https://', () => {
    const insecure = buildEmailSignature({
      name: 'A',
      handle: 'a',
      avatarUrl: 'http://example.com/a.png',
    });
    expect(insecure.html).not.toContain('example.com');

    const dataUri = buildEmailSignature({
      name: 'A',
      handle: 'a',
      avatarUrl: 'data:image/png;base64,AAAA',
    });
    expect(dataUri.html).not.toContain('data:image/png');

    const secure = buildEmailSignature({
      name: 'A',
      handle: 'a',
      avatarUrl: 'https://cdn.example.com/a.png',
    });
    expect(secure.html).toContain('https://cdn.example.com/a.png');
  });

  it('omits the Jovie footer when hideJovieBranding=true', () => {
    const { html, text } = buildEmailSignature({
      name: 'A',
      handle: 'a',
      hideJovieBranding: true,
    });
    expect(html).not.toContain('Get yours at');
    expect(text).not.toContain('Get yours at');
  });

  it('includes branding UTM params on the footer link', () => {
    const { html } = buildEmailSignature({ name: 'A', handle: 'a' });
    expect(html).toContain('utm_source=via_jovie');
    expect(html).toContain('utm_medium=email_signature');
    expect(html).toContain('utm_campaign=via-jovie-footer');
  });

  it('produces table-only HTML with no flexbox/grid/style blocks', () => {
    const { html } = buildEmailSignature({
      name: 'A',
      handle: 'a',
      avatarUrl: 'https://cdn.example.com/a.png',
    });
    expect(html).toContain('<table');
    expect(html).not.toContain('<style');
    expect(html).not.toMatch(/display\s*:\s*(flex|grid)/);
    expect(html).not.toContain('--');
  });

  it('is three lines: name, one line, address', () => {
    const { text } = buildEmailSignature({
      name: 'Ivo Lindqvist',
      handle: 'ivo',
      tagline: 'Electronic • Gothenburg',
      hideJovieBranding: true,
    });
    expect(text).toBe('Ivo Lindqvist\nElectronic • Gothenburg\njov.ie/ivo');
  });

  it('leaves the name to the mail app and greys the rest once', () => {
    const { html } = buildEmailSignature({
      name: 'A',
      handle: 'a',
      tagline: 'Producer',
      avatarUrl: 'https://cdn.example.com/a.png',
    });
    const colours = [...html.matchAll(/(?<!-)color:([^;"]+)/g)].map(m => m[1]);
    expect(new Set(colours)).toEqual(
      new Set(['inherit', EMAIL_THEME.light.secondary])
    );
    expect(html).toContain('font-weight:600;">A</div>');
  });

  it('uses only styles Gmail keeps', () => {
    const { html } = buildEmailSignature({
      name: 'A',
      handle: 'a',
      tagline: 'Producer',
      avatarUrl: 'https://cdn.example.com/a.png',
      virtual: true,
    });
    expect(html).not.toMatch(/opacity|object-fit|background:/);
    // The label must not run into the name where margins are dropped.
    expect(html).toContain('>A <span');
  });

  it('says nothing extra when images are blocked', () => {
    const { html } = buildEmailSignature({
      name: 'A',
      handle: 'a',
      avatarUrl: 'https://cdn.example.com/a.png',
    });
    expect(html.match(/alt="([^"]*)"/)?.[1]).toBe('');
  });

  it('labels a virtual profile in both versions, and never a real one', () => {
    const input = {
      name: 'Chloe',
      handle: 'chloe',
      tagline: 'Support Agent @ Jovie, not a person',
      hideJovieBranding: true,
    };
    const virtual = buildEmailSignature({ ...input, virtual: true });
    expect(virtual.html).toContain('>Virtual</span>');
    expect(virtual.text).toBe(
      'Chloe (Virtual)\nSupport Agent @ Jovie, not a person\njov.ie/chloe'
    );

    const real = buildEmailSignature(input);
    expect(real.html).not.toContain('Virtual');
    expect(real.text).not.toContain('Virtual');
  });
});
