import { describe, expect, it } from 'vitest';
import {
  hasAppFixtureCaptureState,
  prepareAppFixtureCapture,
} from '../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import { hasLaunchCaptureState } from '../../../.github/scripts/pr-visual-capture-launch.mjs';

const LIBRARY = '/renders/surfaces/library-catalog';
const METADATA = '/renders/surfaces/metadata-agent';
const CONNECTORS = '/renders/surfaces/connectors';

function pageFixture({ missing = '', present = [] } = {}) {
  const locator = path => ({
    filter: () => locator(path),
    first: () => locator(path),
    getByTestId: id => locator(`${path}/${id}`),
    getByRole: (role, options) =>
      locator(`${path}/${role}:${String(options?.name ?? '')}`),
    getByText: text => locator(`${path}/${String(text)}`),
    waitFor: async () => {
      if (missing && path.includes(missing))
        throw new Error(`Missing ${missing}`);
    },
    count: async () =>
      present.some(fragment => path.includes(fragment)) ? 1 : 0,
  });
  return locator('page');
}

describe('app render fixture producers', () => {
  it('requires every library fixture row and no dataless column', async () => {
    const observed = await prepareAppFixtureCapture(pageFixture(), LIBRARY);
    expect(observed).toEqual({
      state: 'library-catalog-row-states',
      rows: ['Take Me Over', 'Night Drive', 'Summer Lights'],
      presentationOnly: true,
    });
    expect(hasLaunchCaptureState(LIBRARY, observed)).toBe(true);
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ missing: 'Summer Lights' }),
        LIBRARY
      )
    ).rejects.toThrow('Missing Summer Lights');
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ present: ['columnheader'] }),
        LIBRARY
      )
    ).rejects.toThrow('no data source');
  });

  it('requires the prepared metadata package and no dead-end copy', async () => {
    const observed = await prepareAppFixtureCapture(pageFixture(), METADATA);
    expect(observed).toEqual({
      state: 'metadata-agent-prepared-package',
      releaseTitle: 'Take Me Over',
      presentationOnly: true,
    });
    expect(hasLaunchCaptureState(METADATA, observed)).toBe(true);
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ present: ['unavailable'] }),
        METADATA
      )
    ).rejects.toThrow('dead-end copy');
  });

  it('requires Connections with a not-offered connector and no dead Connect', async () => {
    const observed = await prepareAppFixtureCapture(pageFixture(), CONNECTORS);
    expect(observed).toEqual({
      state: 'connectors-offered-and-not-offered',
      notOffered: ['Spotify'],
      presentationOnly: true,
    });
    expect(hasLaunchCaptureState(CONNECTORS, observed)).toBe(true);
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ missing: 'Not Offered' }),
        CONNECTORS
      )
    ).rejects.toThrow('Missing Not Offered');
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ present: ['Connect Spotify'] }),
        CONNECTORS
      )
    ).rejects.toThrow('cannot start');
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ present: ['unavailable'] }),
        CONNECTORS
      )
    ).rejects.toThrow('dead-end copy');
  });

  it('rejects a capture that never proved the fixture state', () => {
    expect(hasAppFixtureCaptureState(LIBRARY, undefined)).toBe(false);
    expect(hasLaunchCaptureState(METADATA, { state: 'other' })).toBe(false);
    expect(hasAppFixtureCaptureState('/app/chat', undefined)).toBe(true);
  });
});
