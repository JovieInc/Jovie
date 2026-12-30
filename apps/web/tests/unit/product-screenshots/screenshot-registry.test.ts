import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARTIST_PROFILE_SECTION_SCREENSHOT_ORDER } from '@/data/artistProfilePageOrder';
import { HOMEPAGE_LAUNCH_COPY } from '@/data/homepageLaunchCopy';
import { CANONICAL_SURFACES } from '@/lib/canonical-surfaces';
import { DESKTOP_PROFILE_READY_SELECTOR } from '../../../lib/screenshots/profile-ready';
import {
  SCREENSHOT_MOBILE_SAFE_AREA,
  SCREENSHOT_SCENARIOS,
} from '../../../lib/screenshots/registry';

const TIM_WHITE_PROFILE_SCREENSHOT_IDS = [
  'tim-white-profile-tour-mobile',
  'tim-white-profile-tour-nearby-mobile',
  'tim-white-profile-pay-mobile',
  'tim-white-profile-presave-mobile',
  'tim-white-profile-live-mobile',
  'tim-white-profile-video-mobile',
  'tim-white-profile-subscribe-mobile',
  'tim-white-profile-contact-mobile',
  'tim-white-profile-listen-mobile',
  'tim-white-profile-playlist-fallback-mobile',
  'tim-white-profile-listen-fallback-mobile',
  'tim-white-profile-alerts-fallback-mobile',
  'tim-white-profile-events-empty-mobile',
  'tim-white-profile-more-menu-mobile',
] as const;

describe('screenshot registry', () => {
  it('uses unique scenario ids', () => {
    const ids = SCREENSHOT_SCENARIOS.map(scenario => scenario.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('uses unique public export paths', () => {
    const exportPaths = SCREENSHOT_SCENARIOS.flatMap(scenario =>
      scenario.publicExportPath ? [scenario.publicExportPath] : []
    );
    expect(new Set(exportPaths).size).toBe(exportPaths.length);
  });

  it('points every scenario at a valid app route', () => {
    for (const scenario of SCREENSHOT_SCENARIOS) {
      expect(scenario.route.startsWith('/')).toBe(true);
      expect(scenario.waitFor.length).toBeGreaterThan(0);
      expect(scenario.consumers).toContain('admin');
    }
  });

  it('waits only for test ids the app still renders', () => {
    const webRoot = resolve(__dirname, '../../..');
    const source = globSync('{app,components,data}/**/*.{ts,tsx}', {
      cwd: webRoot,
      exclude: path => /\.(test|stories)\.tsx?$/.test(String(path)),
    })
      .map(path => readFileSync(resolve(webRoot, path), 'utf8'))
      .join('\n');
    // Composed from the phone state id, so the full string is never a literal.
    const composed = ['homepage-phone-state-'];
    const testIds = new Set(
      SCREENSHOT_SCENARIOS.flatMap(({ waitFor, captureSelector }) =>
        [
          ...`${waitFor} ${captureSelector ?? ''}`.matchAll(
            /data-testid="([^"]+)"/g
          ),
        ].map(match => match[1])
      )
    );

    const missing = [...testIds].filter(
      testId =>
        !source.includes(testId) &&
        !composed.some(
          prefix => testId.startsWith(prefix) && source.includes(prefix)
        )
    );
    expect(missing).toEqual([]);
  });

  it('maps canonical surface screenshots back to the canonical surface registry', () => {
    for (const surface of CANONICAL_SURFACES) {
      for (const screenshotId of surface.screenshotIds) {
        const scenario = SCREENSHOT_SCENARIOS.find(
          currentScenario => currentScenario.id === screenshotId
        );

        expect(scenario?.canonicalSurfaceId).toBe(surface.id);
        expect(scenario?.canonicalSurfaceLabel).toBe(surface.label);
        expect(scenario?.canonicalSurfaceReviewRoute).toBe(surface.reviewRoute);
      }
    }
  });

  it('keeps canonical screenshot scenarios backed by declared demo mirrors', () => {
    for (const surface of CANONICAL_SURFACES) {
      expect(surface.sourceComponent.length).toBeGreaterThan(0);

      for (const screenshotId of surface.screenshotIds) {
        const scenario = SCREENSHOT_SCENARIOS.find(
          currentScenario => currentScenario.id === screenshotId
        );

        expect(scenario?.route).toBe(surface.demoRoute);
      }
    }
  });

  it('leaves non-canonical captures unassigned', () => {
    const nonCanonicalScenarios = SCREENSHOT_SCENARIOS.filter(
      scenario => scenario.canonicalSurfaceId === undefined
    );

    expect(nonCanonicalScenarios.length).toBeGreaterThan(0);

    for (const scenario of nonCanonicalScenarios) {
      expect(scenario.canonicalSurfaceLabel).toBeUndefined();
      expect(scenario.canonicalSurfaceReviewRoute).toBeUndefined();
    }
  });

  it('keeps artist profile section screenshots in page order', () => {
    const expectedIds = ARTIST_PROFILE_SECTION_SCREENSHOT_ORDER.flatMap(
      section =>
        section.screenshotScenarioId ? [section.screenshotScenarioId] : []
    );
    const actualIds = SCREENSHOT_SCENARIOS.map(scenario => scenario.id).filter(
      id => expectedIds.includes(id)
    );

    expect(actualIds).toEqual(expectedIds);

    for (const section of ARTIST_PROFILE_SECTION_SCREENSHOT_ORDER) {
      const scenario = SCREENSHOT_SCENARIOS.find(
        currentScenario => currentScenario.id === section.screenshotScenarioId
      );

      expect(scenario?.route).toBe('/artist-profiles');
      expect(scenario?.captureTarget).toBe('locator');
      expect(scenario?.captureSelector).toBe(
        `[data-testid="${section.testId}"]`
      );
      expect(scenario?.waitFor).toBe(`[data-testid="${section.testId}"]`);
    }
  });

  it('drops the cut product-truth section screenshot from the live page order', () => {
    // JOV-14242 removed annotated-truth / spec-wall from the six-section LP.
    expect(
      ARTIST_PROFILE_SECTION_SCREENSHOT_ORDER.some(
        section =>
          section.screenshotScenarioId ===
          'artist-profile-spec-wall-section-desktop'
      )
    ).toBe(false);
    expect(
      SCREENSHOT_SCENARIOS.find(
        currentScenario =>
          currentScenario.id === 'artist-profile-spec-wall-section-desktop'
      )
    ).toBeUndefined();
  });

  it('uses Tim White profile screenshots as the artist mode source of truth', () => {
    const scenarioIds = new Set(
      SCREENSHOT_SCENARIOS.map(scenario => scenario.id)
    );

    for (const id of TIM_WHITE_PROFILE_SCREENSHOT_IDS) {
      expect(scenarioIds.has(id)).toBe(true);
    }

    for (const scenario of SCREENSHOT_SCENARIOS) {
      expect(scenario.id.startsWith('artist-profile-mode-')).toBe(false);
      expect(
        scenario.publicExportPath?.startsWith('artist-profile-mode-') ?? false
      ).toBe(false);
    }
  });

  it('waits for the single-state preview on Tim White state captures', () => {
    // With ?state=, the showcase renders only the single-state preview; the
    // full-profile wrapper testid never appears, so waiting for it times out.
    const stateScenarios = SCREENSHOT_SCENARIOS.filter(scenario =>
      scenario.route.startsWith('/demo/showcase/tim-white-profile?state=')
    );

    expect(stateScenarios.length).toBeGreaterThan(0);
    for (const scenario of stateScenarios) {
      expect(scenario.waitFor, scenario.id).not.toBe(
        '[data-testid="demo-showcase-tim-white-profile"]'
      );
    }
  });

  it('waits for the visible profile surface on desktop captures', () => {
    const desktopProfileIds = [
      'tim-white-profile-live-desktop',
      'tim-white-profile-mainstream-desktop',
      'public-profile-desktop',
    ];

    for (const id of desktopProfileIds) {
      const scenario = SCREENSHOT_SCENARIOS.find(
        currentScenario => currentScenario.id === id
      );

      expect(scenario?.waitFor).toBe(DESKTOP_PROFILE_READY_SELECTOR);
    }
  });

  it('keeps homepage artist profile carousel screenshots synced to Tim White profile demo captures', () => {
    const cardScenarioIds = HOMEPAGE_LAUNCH_COPY.artistProfiles.cards.map(
      card => card.screenshotScenarioId
    );

    expect(cardScenarioIds).toEqual([
      'tim-white-profile-pay-mobile',
      'tim-white-profile-listen-mobile',
      'tim-white-profile-subscribe-mobile',
      'tim-white-profile-tour-mobile',
      'tim-white-profile-presave-mobile',
    ]);
    expect(cardScenarioIds).not.toContain('public-profile-mobile');

    for (const id of cardScenarioIds) {
      const scenario = SCREENSHOT_SCENARIOS.find(
        currentScenario => currentScenario.id === id
      );

      expect(scenario?.route).toContain('/demo/showcase/tim-white-profile');
      expect(scenario?.viewport).toBe('mobile');
      expect(scenario?.consumers).toContain('marketing-export');
      expect(scenario?.publicExportPath).toMatch(
        /^tim-white-profile-.+-phone\.png$/
      );
      expect(scenario?.publicExportPath).not.toBe('profile-phone.png');
    }
  });

  it('keeps retired Shell v1 experiments out of the screenshot catalog', () => {
    expect(
      SCREENSHOT_SCENARIOS.some(scenario => scenario.id.startsWith('shell-v1-'))
    ).toBe(false);
  });

  it('freezes the capture section screenshot on the subscribed state', () => {
    const scenario = SCREENSHOT_SCENARIOS.find(
      currentScenario =>
        currentScenario.id === 'artist-profile-capture-section-desktop'
    );

    expect(scenario?.reducedMotion).toBe(true);
  });

  it('waits for the empty Events card on the events-empty capture', () => {
    // ProfileEventsCard renders nothing when empty, so the capture waits for
    // the single-state preview that ?state=events-empty mounts. The bare
    // demo-showcase-tim-white-profile wrapper only exists without ?state=.
    const waitTargets = new Map(
      SCREENSHOT_SCENARIOS.map(({ id, waitFor }) => [id, waitFor])
    );
    const cardSource = readFileSync(
      resolve(
        process.cwd(),
        'components/features/profile/ProfileEventsCard.tsx'
      ),
      'utf8'
    );

    expect(cardSource).toContain('return null');
    expect(waitTargets.get('tim-white-profile-events-empty-mobile')).toBe(
      '[data-testid="demo-showcase-tim-white-profile-state"]'
    );
  });

  it('captures mobile screens below the phone frame island', () => {
    expect(SCREENSHOT_MOBILE_SAFE_AREA.top).toBe(59);
    expect(SCREENSHOT_MOBILE_SAFE_AREA.bottom).toBe(0);
    const spec = readFileSync(
      resolve(__dirname, '../../product-screenshots/catalog.spec.ts'),
      'utf8'
    );
    expect(spec).toContain('Emulation.setSafeAreaInsetsOverride');
    expect(spec).toContain('insets: SCREENSHOT_MOBILE_SAFE_AREA');
  });
});
