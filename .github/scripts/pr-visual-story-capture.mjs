import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const stories = [
  [
    'admin/CapabilityEvidenceMatrix.tsx',
    'admin-capabilityevidencematrix--configured-unobserved',
  ],
  [
    'admin/hud/HudShipperPanels.tsx',
    'features-admin-hud-hudshipperpanels--partial',
  ],
  [
    'admin/table/AdminTableShell.states.stories.tsx',
    'features-admin-admintableshell-states--long-content-scrolling-body',
  ],
  [
    'admin/wiki/WikiPageArticle.states.stories.tsx',
    'features-admin-wiki-wikipagearticle-states--rtl-article',
  ],
  [
    'alerts/AlertGrowthLanding.tsx',
    'features-alerts-alertgrowthlanding--default',
  ],
  [
    'dashboard/dashboard-nav/CustomerNavMoreMenu.states.stories.tsx',
    'dashboard-nav-customernavmoremenu-states--rtl-trigger',
  ],
  [
    'dashboard/molecules/MatchConfidenceBreakdown.tsx',
    'dashboard-molecules-matchconfidencebreakdown--medium-confidence',
  ],
  [
    'dashboard/molecules/UniversalLinkInputPlatformSelector.tsx',
    'features-dashboard-molecules-universallinkinputplatformselector--rtl-open-menu',
  ],
  [
    'dashboard/organisms/LiquidGlassMenu.states.stories.tsx',
    'dashboard-organisms-liquidglassmenu-states--long-content-labels',
  ],
  [
    'dashboard/organisms/SettingsTouringSection.tsx',
    'dashboard-organisms-settingstouringsection-states--partial',
  ],
  [
    'dashboard/organisms/releases/cells/AvailabilityCell.stories.tsx',
    'features-dashboard-organisms-releases-cells-availabilitycell--offline',
  ],
  [
    'dashboard/organisms/socials-form/VerificationModal.tsx',
    'dashboard-organisms-socialsform-verificationmodal--error-dns-not-found',
  ],
  [
    'dashboard/tasks/TaskDescriptionHelper.tsx',
    'features-dashboard-tasks-taskdescriptionhelper-states--long-content-bullets',
  ],
  [
    'demo/DemoVideoPlayer.stories.tsx',
    'features-demo-demovideoplayer--empty-no-video-url',
  ],
  [
    'demo/ProductDemoCarousel.tsx',
    'features-demo-productdemocarousel--rtl-carousel',
  ],
  [
    'home/HeroSpotifyResults.states.stories.tsx',
    'marketing-sections-herospotifyresults-states--long-content-name',
  ],
  [
    'home/HeroSpotifyResults.stories.tsx',
    'marketing-sections-herospotifyresults--results',
  ],
  [
    'home/HeroSpotifyResults.tsx',
    'marketing-sections-herospotifyresults--results',
  ],
  [
    'home/HeroSpotifySearch.states.stories.tsx',
    'marketing-sections-herospotifysearch-states--long-content-name',
  ],
  ['landing/VoiceDemoVisual.tsx', 'marketing-landing-voicedemovisual--playing'],
  [
    'library-share/LibraryShareAssetLayouts.tsx',
    'features-libraryshare-libraryshareassetlayouts--empty',
  ],
  [
    'library-share/LibraryShareDropSurface.states.stories.tsx',
    'public-routes-librarysharedrop-states--expired',
  ],
  [
    'library-share/LibraryShareDropSurface.tsx',
    'public-routes-librarysharedrop-states--expired',
  ],
];
// Route pages and fan-facing templates outside components/features, keyed by
// repo path; their stories live in apps/web/.storybook/stories.
const pageStories = [
  [
    'apps/web/app/app/(shell)/admin/chat-playground/ChatUiPlayground.tsx',
    'internal-chatuiplayground--catalog',
  ],
  [
    'apps/web/app/app/(shell)/dashboard/release-plan/page.tsx',
    'pages-dashboard-release-plan--empty',
  ],
  [
    'apps/web/lib/email/templates/release-day-notification.ts',
    'pages-fan-notifications--release-day',
  ],
  [
    'apps/web/lib/notifications/client.ts',
    'pages-fan-notifications--subscribe-confirmation',
  ],
];
const storyRoutes = new Map(
  [
    ...stories.map(([file, id]) => [
      `apps/web/components/features/${file}`,
      id,
    ]),
    ...pageStories,
  ].map(([file, id]) => [file, `/iframe.html?id=${id}&viewMode=story`])
);

export function storyCaptureRoute(file) {
  return storyRoutes.get(file);
}

export function captureStoryId(route) {
  return /^\/iframe\.html\?id=([a-z0-9-]+)&viewMode=story$/.exec(route)?.[1];
}

export async function startCaptureStorybook(routes) {
  const ids = routes.map(captureStoryId).filter(Boolean);
  if (ids.length === 0) return null;
  const origin = 'http://127.0.0.1:6016';
  const server = spawn(
    'pnpm',
    [
      '--filter',
      '@jovie/web',
      'exec',
      'storybook',
      'dev',
      '--host',
      '127.0.0.1',
      '-p',
      '6016',
      '--exact-port',
      '--no-open',
      '--ci',
    ],
    {
      detached: true,
      stdio: ['ignore', 'inherit', 'inherit'],
    }
  );
  let startError;
  server.once('error', error => {
    startError = error;
  });
  function stop() {
    if (!server.pid || server.exitCode !== null || server.signalCode !== null)
      return;
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
  try {
    for (let attempt = 0; attempt < 90; attempt += 1) {
      if (startError) throw startError;
      if (server.exitCode !== null || server.signalCode !== null)
        throw new Error('Capture Storybook exited before it was ready');
      const index = await fetch(`${origin}/index.json`, {
        signal: AbortSignal.timeout(10_000),
      })
        .then(response => (response.ok ? response.json() : null))
        .catch(() => null);
      if (index) {
        const { entries } = index;
        for (const id of ids) {
          if (entries?.[id]?.type !== 'story')
            throw new Error(`Capture Storybook is missing story ${id}`);
        }
        return { origin, stop };
      }
      await delay(2_000);
    }
    throw new Error('Capture Storybook did not become ready');
  } catch (error) {
    stop();
    throw error;
  }
}

export async function watchCaptureStory(page, storyId) {
  await page.addInitScript(id => {
    const state = { rendered: false, error: null };
    globalThis.__jovieVisualStory = state;
    const setup = () => {
      const channel = globalThis.__STORYBOOK_ADDONS_CHANNEL__;
      if (!channel) {
        setTimeout(setup, 5);
        return;
      }
      channel.on('storyRendered', renderedId => {
        state.rendered = renderedId === id;
      });
      for (const event of [
        'storyMissing',
        'storyErrored',
        'storyThrewException',
        'playFunctionThrewException',
        'unhandledErrorsWhilePlaying',
      ]) {
        channel.on(event, payload => {
          state.error = payload?.message ?? payload?.description ?? event;
        });
      }
    };
    setup();
  }, storyId);
}

export async function assertCapturedStory(page, storyId, timeout) {
  const handle = await page.waitForFunction(
    () => {
      const state = globalThis.__jovieVisualStory;
      return state?.rendered || state?.error ? state : null;
    },
    null,
    { timeout }
  );
  const state = await handle.jsonValue();
  if (state.error) throw new Error(`Story ${storyId}: ${state.error}`);
  // Modal stories paint into a portal outside the Storybook root.
  await page
    .locator('#storybook-root > :visible, [role="dialog"]:visible')
    .first()
    .waitFor({ timeout });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}
