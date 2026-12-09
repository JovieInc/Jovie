import { describe, expect, it, vi } from 'vitest';
import {
  hasAppFixtureCaptureState,
  prepareAppFixtureCapture,
} from '../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import {
  hasLaunchCaptureState,
  prepareLaunchCapture,
} from '../../../.github/scripts/pr-visual-capture-launch.mjs';

import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const LIBRARY = '/renders/surfaces/library-catalog';
const METADATA = '/renders/surfaces/metadata-agent';
const REFERRAL = '/renders/surfaces/referral-link';
const CONNECTORS = '/renders/surfaces/settings-connectors';
const WORK = '/renders/surfaces/library-work';
const FOUNDER = '/renders/surfaces/founder-funnel';
const FOUNDER_DESCRIPTION =
  'Accounts created during the fixture window. Inspect underlying entities.';

function pageFixture({
  missing = '',
  present = [],
  clicks = [],
  description = FOUNDER_DESCRIPTION,
  cardKind = 'revenue',
} = {}) {
  const locator = path => ({
    filter: () => locator(path),
    first: () => locator(path),
    locator: selector => locator(`${path}/${selector}`),
    getByTestId: id => locator(`${path}/${id}`),
    getByRole: (role, options) =>
      locator(`${path}/${role}:${String(options?.name ?? '')}`),
    getByText: text => locator(`${path}/${String(text)}`),
    and: () => locator(path),
    evaluate: async () => description,
    getAttribute: async () => cardKind,
    scrollIntoViewIfNeeded: async () => {},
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
  it.each([
    'apps/web/app/app/(shell)/releases/[releaseId]/faces/page.tsx',
    'apps/web/app/app/(shell)/releases/[releaseId]/faces/FaceReviewPanel.tsx',
    'apps/web/lib/releases/face-review.server.ts',
    'apps/web/lib/screen-cert/ReleaseFaceApprovalsRenderFixture.tsx',
  ])('captures release face approvals for %s', file => {
    const routing = routeChangedFiles([file]);
    expect(routing.routes).toEqual([
      '/renders/surfaces/release-face-approvals',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
  });

  it('requires a visible seeded row to certify the Releases showcase', async () => {
    const route = '/demo/showcase/releases';
    const title = "I'm Not Alone Remixes";
    const observed = await prepareLaunchCapture(pageFixture(), route);
    expect(observed).toEqual({
      state: 'releases-populated',
      releaseTitle: title,
      presentationOnly: true,
    });
    expect(hasLaunchCaptureState(route, observed)).toBe(true);
    expect(
      hasLaunchCaptureState(route, { ...observed, releaseTitle: null })
    ).toBe(false);
    await expect(
      prepareLaunchCapture(
        pageFixture({
          missing: `shell-releases-view/[data-shell-release-row]/${title}`,
        }),
        route
      )
    ).rejects.toThrow('Missing shell-releases-view');
  });

  it('requires the Markdoc mention and the populated tool card with its chart', async () => {
    const route = '/renders/surfaces/chat-tool-result';
    const observed = await prepareAppFixtureCapture(pageFixture(), route);
    expect(hasLaunchCaptureState(route, observed)).toBe(true);
    expect(hasLaunchCaptureState(route, undefined)).toBe(false);
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ missing: 'chat-ops-data-card-chart' }),
        route
      )
    ).rejects.toThrow('Missing chat-ops-data-card-chart');
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ missing: 'entity-mention-span/Northstar Records' }),
        route
      )
    ).rejects.toThrow('Missing entity-mention-span');
    await expect(
      prepareAppFixtureCapture(pageFixture({ cardKind: 'shipping' }), route)
    ).rejects.toThrow('Expected a revenue tool card');
  });

  it('requires the Founder Funnel drill-down and its measured description', async () => {
    const observed = await prepareAppFixtureCapture(pageFixture(), FOUNDER);
    expect(observed).toEqual({
      state: 'founder-funnel-loaded',
      adminActivation: 17,
      description: FOUNDER_DESCRIPTION,
      presentationOnly: true,
    });
    expect(hasLaunchCaptureState(FOUNDER, observed)).toBe(true);
    expect(
      hasLaunchCaptureState(FOUNDER, { ...observed, description: null })
    ).toBe(false);
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ missing: 'Onboarding complete' }),
        FOUNDER
      )
    ).rejects.toThrow('Missing Onboarding complete');
    await expect(
      prepareAppFixtureCapture(pageFixture({ missing: '42' }), FOUNDER)
    ).rejects.toThrow('Missing 42');
    await expect(
      prepareAppFixtureCapture(pageFixture({ description: null }), FOUNDER)
    ).rejects.toThrow('Founder Funnel drill-down has no fixture description');
  });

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

  it('requires the audio detail, waveform, and recording-specific snippet read', async () => {
    const audioRoute = `${WORK}?capture=audio`;
    const page = pageFixture();
    page.route = vi.fn();
    page.waitForResponse = vi.fn(async matches => {
      const response = previewUrl => ({
        url: () =>
          `http://localhost/api/library/audio/snippet?previewUrl=${encodeURIComponent(previewUrl)}`,
        ok: () => true,
      });
      expect(matches(response(''))).toBe(false);
      expect(matches(response('https://cdn.invalid/preview.mp3'))).toBe(true);
    });

    const observed = await prepareAppFixtureCapture(page, audioRoute);
    expect(observed.state).toBe('library-work-audio-detail');
    expect(hasLaunchCaptureState(audioRoute, observed)).toBe(true);
    expect(hasLaunchCaptureState(WORK, observed)).toBe(false);

    const missingWaveform = pageFixture({
      missing: 'audio-waveform-surface/svg',
    });
    missingWaveform.route = page.route;
    missingWaveform.waitForResponse = page.waitForResponse;
    await expect(
      prepareAppFixtureCapture(missingWaveform, audioRoute)
    ).rejects.toThrow('Missing audio-waveform-surface/svg');
  });

  it('rejects a capture that never proved the fixture state', () => {
    expect(hasAppFixtureCaptureState(LIBRARY, undefined)).toBe(false);
    expect(hasLaunchCaptureState(METADATA, { state: 'other' })).toBe(false);
    expect(hasAppFixtureCaptureState('/app/chat', undefined)).toBe(true);
  });
});

const HOME_SURVEY_ROUTE = '/renders/surfaces/home-survey';

function homeSurveyPageFixture({
  reachable = true,
  completes = true,
  fixtureTop = 0,
  keyboardReaches = true,
} = {}) {
  const submit = vi.fn();
  let scrollTop = 0;
  let activeElement = null;
  const rect = (x, y, width, height) => ({
    x,
    y,
    width,
    height,
    top: y,
    bottom: y + height,
    left: x,
    right: x + width,
  });
  const button = {
    getBoundingClientRect: () => rect(40, 460 - scrollTop, 120, 32),
    contains: target => target === button,
  };
  const textarea = {
    matches: selector =>
      selector === '[data-testid="pmf-survey-card"] textarea',
  };
  const scroll = { getBoundingClientRect: () => rect(0, 48, 615, 303) };
  const navigation = { getBoundingClientRect: () => rect(0, 351, 615, 56) };
  const elements = {
    '[data-testid="pmf-survey-submit"]': button,
    '[data-testid="opportunity-inbox-scroll"]': scroll,
    '[data-testid="app-shell-mobile-bottom-surface"]': navigation,
  };
  const locator = id => ({
    waitFor: async () => {
      if (id === 'Thanks for answering' && !completes)
        throw new Error('Survey did not complete');
    },
    click: async () => {
      if (id === 'Send answer') submit();
      if (id === 'Very Disappointed') activeElement = null;
    },
    boundingBox: async () => {
      if (id === 'home-survey-render-fixture')
        return rect(0, fixtureTop, 615, 407);
      if (id === 'opportunity-inbox-scroll')
        return scroll.getBoundingClientRect();
      if (id === 'app-shell-mobile-bottom-surface')
        return navigation.getBoundingClientRect();
      if (id === 'Send answer') return button.getBoundingClientRect();
      throw new Error(`Unmeasured locator: ${id}`);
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
    mouse: {
      wheel: vi.fn(async (_, delta) => {
        scrollTop += delta;
      }),
    },
    keyboard: {
      press: vi.fn(async key => {
        if (key === 'Tab' && keyboardReaches) {
          activeElement = activeElement === textarea ? button : textarea;
        }
        if (key === 'Enter' && activeElement === button) submit();
      }),
    },
    waitForFunction: async (predicate, argument) => {
      vi.stubGlobal('innerWidth', 615);
      vi.stubGlobal('innerHeight', 407);
      vi.stubGlobal('document', {
        activeElement,
        querySelector: selector => elements[selector] ?? null,
        elementFromPoint: () => (reachable ? button : null),
      });
      try {
        if (!predicate(argument))
          throw new Error('Action or focus is unreachable');
      } finally {
        vi.unstubAllGlobals();
      }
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
    expect(page.mouse.wheel).toHaveBeenCalledExactlyOnceWith(0, 149);
    expect(page.keyboard.press.mock.calls).toEqual([
      ['Tab'],
      ['Tab'],
      ['Enter'],
    ]);
    expect(evidence.keyboardCompletedPresentation).toBe(true);
  });

  it('rejects a fixture shifted outside the app viewport before interaction', async () => {
    const page = homeSurveyPageFixture({ fixtureTop: 72 });
    await expect(
      prepareAppFixtureCapture(page, HOME_SURVEY_ROUTE)
    ).rejects.toThrow('fixture must fill the app viewport');
    expect(page.mouse.wheel).not.toHaveBeenCalled();
    expect(page.submit).not.toHaveBeenCalled();
  });

  it('requires native Tab navigation to the optional field and submit', async () => {
    const page = homeSurveyPageFixture({ keyboardReaches: false });
    await expect(
      prepareAppFixtureCapture(page, HOME_SURVEY_ROUTE)
    ).rejects.toThrow('Action or focus is unreachable');
    expect(page.submit).not.toHaveBeenCalled();
  });

  it('cannot certify a visible but clipped action', async () => {
    const page = homeSurveyPageFixture({ reachable: false });
    await expect(
      prepareAppFixtureCapture(page, HOME_SURVEY_ROUTE)
    ).rejects.toThrow('Action or focus is unreachable');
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
    {
      state: 'home-survey-scroll-ready',
      testedViewport: { width: 615, height: 407 },
      completedPresentation: true,
      presentationOnly: true,
    },
  ])('rejects incomplete or wrong-viewport proof', evidence => {
    expect(hasAppFixtureCaptureState(HOME_SURVEY_ROUTE, evidence)).toBe(false);
  });
});

const faceApprovalsRoute =
  '/iframe.html?id=dashboard-release-tasks-releasefaceapprovals--release-workflow&viewMode=story';
const editor =
  'apps/web/components/features/dashboard/release-tasks/ReleaseFaceApprovals.tsx';
const inspector =
  'apps/web/components/features/library/WorkInspectorActions.tsx';

describe('face approvals visual evidence', () => {
  it('keeps both captures when the shared release workspace changes', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/dashboard/release-tasks/ReleaseTaskPage.tsx',
      ]).routes
    ).toEqual([
      '/iframe.html?id=dashboard-release-tasks-releasefaceapprovals--release-workflow&viewMode=story',
      '/iframe.html?id=dashboard-release-tasks-releasetaskpage--artwork-face-review&viewMode=story',
    ]);
  });

  it('captures the roster and its Library link while retaining standalone inspector coverage', () => {
    expect(routeChangedFiles([editor, inspector])).toMatchObject({
      routes: [faceApprovalsRoute],
      review_status: 'advisory',
    });
    expect(routeChangedFiles([inspector])).toMatchObject({
      review_status: 'unavailable',
      missingCoverage: [
        { file: inspector, requiredState: 'work-inspector-overview' },
      ],
    });
  });
});
