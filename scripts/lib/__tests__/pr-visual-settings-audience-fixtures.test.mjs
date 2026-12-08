import { describe, expect, it } from 'vitest';
import {
  hasAppFixtureCaptureState,
  prepareAppFixtureCapture,
} from '../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import { pageFixture } from './pr-visual-page-fixture.mjs';

const AUDIENCE = '/renders/surfaces/settings-audience';

describe('settings audience app render fixture', () => {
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
