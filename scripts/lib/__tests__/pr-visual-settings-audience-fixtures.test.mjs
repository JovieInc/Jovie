import { describe, expect, it } from 'vitest';
import {
  hasAppFixtureCaptureState,
  prepareAppFixtureCapture,
} from '../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import { installSettingsAudienceCapture } from '../../../.github/scripts/pr-visual-capture-settings-fixtures.mjs';
import { pageFixture } from './pr-visual-page-fixture.mjs';

const AUDIENCE = '/renders/surfaces/settings-audience';

describe('settings audience app render fixture', () => {
  it('stubs billing and pixel reads before capture navigates', async () => {
    const routes = [];
    const page = {
      route: async (pattern, handler) => {
        routes.push(String(pattern));
        expect(typeof handler).toBe('function');
      },
    };
    await installSettingsAudienceCapture(page, AUDIENCE);
    expect(routes).toEqual(
      expect.arrayContaining([
        '**/api/billing/status',
        '**/api/billing/price-lock',
        '**/api/dashboard/pixels',
        '**/api/dashboard/pixels/health',
      ])
    );
    await installSettingsAudienceCapture(page, '/renders/surfaces/other');
    expect(routes).toHaveLength(4);
  });
  it('requires configured pixels and a gated free-plan toggle', async () => {
    const observed = await prepareAppFixtureCapture(pageFixture(), AUDIENCE);
    expect(observed).toEqual({
      state: 'settings-audience-pixels-truth',
      presentationOnly: true,
    });
    expect(hasAppFixtureCaptureState(AUDIENCE, observed)).toBe(true);
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ missing: 'settings-audience-pixels-configured' }),
        AUDIENCE
      )
    ).rejects.toThrow('Missing settings-audience-pixels-configured');
  });
});
