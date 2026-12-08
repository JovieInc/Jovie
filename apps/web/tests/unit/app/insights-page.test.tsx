import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('insights page route contract', () => {
  it('retires standalone insights into the contacts workspace redirect', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'app/app/(shell)/insights/page.tsx'),
      'utf8'
    );

    expect(source).toContain('buildContactsInsightsRedirectPath');
    expect(source).toContain('redirect(');
    expect(source).toContain('APP_ROUTES.CONTACTS');
    expect(source).toContain('InsightsPanelView');
    expect(source).not.toContain('loadAppShellRouteContext');
  });

  it('keeps the audience workspace navigation in the insights panel toolbar', () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        'components/features/dashboard/insights/InsightsPanel.tsx'
      ),
      'utf8'
    );

    expect(source).toContain('AudienceWorkspaceSwitch');
    expect(source).not.toContain('AppSegmentControl');
    expect(source).not.toContain('RouteSegmentControl');
  });
});
