import { describe, expect, it } from 'vitest';
import {
  hasAppFixtureCaptureState,
  prepareAppFixtureCapture,
} from '../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import { hasLaunchCaptureState } from '../../../.github/scripts/pr-visual-capture-launch.mjs';

const LIBRARY = '/renders/surfaces/library-catalog';
const METADATA = '/renders/surfaces/metadata-agent';
const CONNECTORS = '/renders/surfaces/connectors';
const REFERRAL = '/renders/surfaces/referral-link';
const WORK = '/renders/surfaces/library-work';

function pageFixture({ missing = '', present = [], clicks = [] } = {}) {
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
    click: async () => {
      clicks.push(path);
    },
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

  it('requires the loaded and reserved referral rows and no payout claim', async () => {
    const observed = await prepareAppFixtureCapture(pageFixture(), REFERRAL);
    expect(observed).toEqual({
      state: 'referral-link-loaded-and-reserved',
      presentationOnly: true,
    });
    expect(hasLaunchCaptureState(REFERRAL, observed)).toBe(true);
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ missing: 'referral-link-loading' }),
        REFERRAL
      )
    ).rejects.toThrow('Missing referral-link-loading');
    await expect(
      prepareAppFixtureCapture(pageFixture({ present: ['earn'] }), REFERRAL)
    ).rejects.toThrow('promised a payout');
  });

  it('requires every Work row and the opened Files inspector', async () => {
    const clicks = [];
    const observed = await prepareAppFixtureCapture(
      pageFixture({ clicks }),
      WORK
    );
    expect(observed).toEqual({
      state: 'library-work-files-inspector',
      rows: [
        'Take Me Over',
        'Night Drive',
        'Summer Lights',
        'Take Me Over Tee',
        'Night Drive (Official Video)',
      ],
      selectedWork: 'Take Me Over',
      presentationOnly: true,
    });
    expect(clicks).toEqual([
      'page/library-work-render-fixture/library-surface/Take Me Over',
      // The drawer is located from the page: below lg it is portaled to <body>.
      'page/library-asset-drawer/tab:Files',
    ]);
    expect(hasLaunchCaptureState(WORK, observed)).toBe(true);
    expect(
      hasAppFixtureCaptureState(WORK, { ...observed, selectedWork: null })
    ).toBe(false);
    for (const missing of [
      'Night Drive (Official Video)',
      'library-stage-tabs',
      'library-asset-drawer',
      'library-files-panel',
    ])
      await expect(
        prepareAppFixtureCapture(pageFixture({ missing }), WORK)
      ).rejects.toThrow(`Missing ${missing}`);
    await expect(
      prepareAppFixtureCapture(pageFixture({ present: ['unavailable'] }), WORK)
    ).rejects.toThrow('dead-end copy');
  });

  it('rejects a capture that never proved the fixture state', () => {
    expect(hasAppFixtureCaptureState(LIBRARY, undefined)).toBe(false);
    expect(hasLaunchCaptureState(METADATA, { state: 'other' })).toBe(false);
    expect(hasAppFixtureCaptureState('/app/chat', undefined)).toBe(true);
  });
});
