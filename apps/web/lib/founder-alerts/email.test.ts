import { expect, it, vi } from 'vitest';
import { canDeliverToFan } from '../email/gateway/fan-consent';
import registry from '../email/stream-registry.json';
import { getFounderAlertEmail } from '../email/templates/founder-alert';

vi.mock('server-only', () => ({}));

it('says what happened first, escapes names and explains why it is an email', () => {
  const email = getFounderAlertEmail({
    headline: 'New sign-up: Nora <b>Vale</b>',
    lines: ['Artist on Spotify, 1,204 followers'],
  });
  expect(email.subject).toBe('New sign-up: Nora <b>Vale</b>');
  expect(email.html).toContain('Nora &lt;b&gt;Vale&lt;/b&gt;');
  expect(email.html).not.toContain('<b>Vale');
  for (const part of [email.html, email.text]) {
    expect(part).toContain('1,204 followers');
    expect(part).toContain('so this came by email');
  }
});
it('is an open purpose on the stream that can never be paused', async () => {
  expect(registry.purposes['founder-alert']).toBe('active');
  expect(registry.streams.transactional.pausable).toBe(false);
  await expect(
    canDeliverToFan(
      {
        stream: 'transactional',
        purpose: 'founder-alert',
        consent: { basis: 'account-transaction' },
        to: 'operator@fixture.dev',
        subject: 's',
        text: 't',
      },
      undefined
    )
  ).resolves.toBe(true);
});
