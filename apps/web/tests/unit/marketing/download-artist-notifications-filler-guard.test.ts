import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const downloadPage = readFileSync(
  resolve(process.cwd(), 'app/(marketing)/download/page.tsx'),
  'utf8'
);

const notificationsCopy = readFileSync(
  resolve(process.cwd(), 'data/artistNotificationsCopy.ts'),
  'utf8'
);

describe('marketing filler card guards (JOV-17136)', () => {
  it('keeps /download install details off icon-headed filler cards', () => {
    expect(downloadPage).not.toMatch(/\binstallCards\b/);
    expect(downloadPage).not.toMatch(/ShieldCheck|Sparkles|QrCode/);
    expect(downloadPage).toContain('installLead');
  });

  it('drops duplicate reactivation outcome cards from /artist-notifications copy', () => {
    expect(notificationsCopy).toMatch(/outputs:\s*\[\s*\],/);
    expect(notificationsCopy).not.toMatch(/release-alerts/);
  });
});
