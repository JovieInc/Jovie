import { describe, expect, it, vi } from 'vitest';
import {
  hasAppFixtureCaptureState,
  prepareAppFixtureCapture,
} from '../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import { hasLaunchCaptureState } from '../../../.github/scripts/pr-visual-capture-launch.mjs';

const LIBRARY = '/renders/surfaces/library-catalog';
const METADATA = '/renders/surfaces/metadata-agent';
const REFERRAL = '/renders/surfaces/referral-link';
const CONNECTORS = '/renders/surfaces/settings-connectors';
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

  it('requires setup-unavailable Spotify without Connect and a usable YouTube Connect', async () => {
    const observed = await prepareAppFixtureCapture(pageFixture(), CONNECTORS);
    expect(observed).toEqual({
      state: 'settings-connectors-setup-truth',
      presentationOnly: true,
    });
    expect(hasLaunchCaptureState(CONNECTORS, observed)).toBe(true);
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ missing: 'connector-setup-notice' }),
        CONNECTORS
      )
    ).rejects.toThrow('Missing connector-setup-notice');
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ present: ['Connect Spotify'] }),
        CONNECTORS
      )
    ).rejects.toThrow('Setup-unavailable Spotify still offered Connect');
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ present: ['coming soon'] }),
        CONNECTORS
      )
    ).rejects.toThrow('coming-soon dead-end copy');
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

const HOME_SURVEY_ROUTE = '/renders/surfaces/home-survey';

function homeSurveyPageFixture({ reachable = true, completes = true } = {}) {
  const submit = vi.fn();
  const locator = id => ({
    waitFor: async () => {
      if (id === 'Thanks for answering' && !completes)
        throw new Error('Survey did not complete');
    },
    click: async () => {
      if (id === 'Send answer') submit();
    },
    hover: async () => {},
    scrollIntoViewIfNeeded: async () => {},
  });
  return {
    getByTestId: locator,
    getByRole: (_, options) => locator(options.name),
    getByText: locator,
    viewportSize: () => ({ width: 390, height: 844 }),
    setViewportSize: vi.fn(),
    mouse: { wheel: vi.fn() },
    waitForFunction: async () => {
      if (!reachable) throw new Error('Action is clipped');
    },
    reload: vi.fn(),
    submit,
  };
}

describe('Home survey capture evidence', () => {
  it('requires both short-viewport reachability and the completed UI state', async () => {
    const page = homeSurveyPageFixture();
    const evidence = await prepareAppFixtureCapture(page, HOME_SURVEY_ROUTE);
    expect(hasAppFixtureCaptureState(HOME_SURVEY_ROUTE, evidence)).toBe(true);
    expect(page.setViewportSize).toHaveBeenNthCalledWith(1, {
      width: 615,
      height: 407,
    });
    expect(page.setViewportSize).toHaveBeenLastCalledWith({
      width: 390,
      height: 844,
    });
    expect(page.submit).toHaveBeenCalledOnce();
  });

  it('cannot certify a visible but clipped action', async () => {
    const page = homeSurveyPageFixture({ reachable: false });
    await expect(
      prepareAppFixtureCapture(page, HOME_SURVEY_ROUTE)
    ).rejects.toThrow('Action is clipped');
    expect(page.submit).not.toHaveBeenCalled();
  });

  it('cannot certify a submission that never completed', async () => {
    await expect(
      prepareAppFixtureCapture(
        homeSurveyPageFixture({ completes: false }),
        HOME_SURVEY_ROUTE
      )
    ).rejects.toThrow('Survey did not complete');
  });

  it.each([
    undefined,
    { state: 'home-survey-scroll-ready' },
    {
      state: 'home-survey-scroll-ready',
      testedViewport: { width: 390, height: 844 },
      completedPresentation: true,
      presentationOnly: true,
    },
  ])('rejects incomplete or wrong-viewport proof', evidence => {
    expect(hasAppFixtureCaptureState(HOME_SURVEY_ROUTE, evidence)).toBe(false);
  });
});
