import { expect, it, vi } from 'vitest';
import { getReleaseDayNotificationEmail } from '@/lib/email/release-day-email';
import { buildFanNotificationPreview } from '@/lib/email/templates/release-day-notification';

vi.mock('@/lib/env-server', () => ({ env: {} }));
const fixture = {
  artistName: 'Ivo Lindqvist',
  releaseTitle: 'Night Ferry',
  username: 'ivo',
  slug: 'night-ferry',
  artworkUrl: null,
};
it.each(['single', 'EP', 'album'])(
  'renders a fixed %s without a missing-cover gap',
  kind => {
    const { subject, text, html } = buildFanNotificationPreview({
      ...fixture,
      releaseType: kind.toLowerCase(),
    });
    expect(subject).toBe(`New ${kind} from Ivo Lindqvist`);
    for (const body of [text, html]) {
      expect(body).toContain(
        `Ivo Lindqvist just released a new ${kind}, Night Ferry.`
      );
      expect(body).toContain(
        'You asked for Ivo Lindqvist alerts. Jovie sends them.'
      );
      expect(body).toContain('/ivo/night-ferry');
      expect(body).toContain('Unsubscribe');
      expect(body).not.toMatch(/<img|Powered by|View all platforms|Hey /);
    }
  }
);
it('escapes names and wraps long titles', () => {
  const { html } = buildFanNotificationPreview({
    ...fixture,
    artistName: '<script>',
    releaseTitle: 'X'.repeat(250),
    artworkUrl: 'https://example.com/cover.jpg',
  });
  expect(html).toContain('&lt;script&gt;');
  expect(html).toContain('overflow-wrap:anywhere');
  expect(html.indexOf('<img')).toBeLessThan(html.indexOf('>Listen<'));
});
it('fails closed without signing material', () => {
  expect(() =>
    getReleaseDayNotificationEmail({
      ...fixture,
      subscriberId: 'fixture',
      email: 'fan@example.com',
    })
  ).toThrow('Signed unsubscribe unavailable');
});
