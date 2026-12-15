import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';
import { captureManifest } from '../../../.github/scripts/pr-visual-capture-browser.mjs';
import { evaluateVisualEvidence } from '../../../.github/scripts/pr-visual-evidence-gate.mjs';
import {
  buildCaptureArtifactPaths,
  resolveCaptureJourneyId,
  routeChangedFiles,
} from '../../../.github/scripts/pr-visual-review.mjs';

import { encodePng } from '../../invariants/pen-still-diff-lib.mjs';

const viewports = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};
const screenshots = Object.fromEntries(
  Object.entries(viewports).map(([name, { width, height }]) => [
    name,
    encodePng({ width, height, data: Buffer.alloc(width * height * 4) }),
  ])
);
const baseUrl = 'http://127.0.0.1:3100';
const contacts =
  'apps/web/components/features/dashboard/organisms/contacts-table/ContactDetailSidebar.tsx';
const links = 'apps/web/app/app/(shell)/links/page.tsx';
const home = 'apps/web/app/(home)/page.tsx';

export function routingFixture(head, file = 'docs/README.md') {
  const files = [file];
  return {
    ...routeChangedFiles(files),
    files,
    head_sha: head,
    base_sha: 'b'.repeat(40),
    merge_base_available: true,
  };
}

export function visualGateFixture(file = contacts) {
  const artifactDir = mkdtempSync(join(tmpdir(), 'visual-gate-'));
  onTestFinished(() => rmSync(artifactDir, { recursive: true, force: true }));
  const expectedHeadSha = 'a'.repeat(40);
  const routing = routingFixture(expectedHeadSha, file);
  const [route] = routing.routes;
  const captures = Object.keys(viewports).map(viewport => {
    const { artifactPath: path, outputPath } = buildCaptureArtifactPaths({
      outDir: artifactDir,
      route,
      viewportName: viewport,
    });
    writeFileSync(outputPath, screenshots[viewport]);
    return {
      route,
      viewport,
      path,
      status: 'captured',
      assertion: {
        id: `route-render:${resolveCaptureJourneyId(route) ?? path.slice(0, -4)}`,
        preserved: true,
        expectedOutcome: 'Requested state visible',
      },
      evidence: { screenshot: path },
      observed: {
        coverage: 'captured',
        finalUrl: new URL(route, baseUrl).href,
        statusCode: 200,
        runtimeFailures: [],
        ...(file === links
          ? { state: 'links-inspector-tabs', selectedLink: 'Midnight City' }
          : {}),
        ...(file === contacts
          ? {
              state: 'contacts-selected-detail',
              selectedContact: 'Example',
              rowMode: 'list',
              rowHeights: [44],
            }
          : {}),
      },
    };
  });
  const manifest = captureManifest({
    exactHead: expectedHeadSha,
    baseUrl,
    browserVersion: 'synthetic',
    timeoutMs: 45_000,
    workers: 1,
    circuitBreakerFailures: 2,
    viewports: structuredClone(viewports),
    routes: [route],
    captures,
  });
  const stages = { build: 'success', server: 'success', capture: 'success' };
  /** @param {unknown} [data] Includes deliberately malformed JSON values. */
  function verify(data = manifest) {
    writeFileSync(join(artifactDir, 'routing.json'), JSON.stringify(routing));
    writeFileSync(join(artifactDir, 'manifest.json'), JSON.stringify(data));
    return evaluateVisualEvidence({ artifactDir, stages, expectedHeadSha });
  }
  return { artifactDir, stages, routing, manifest, verify };
}

/**
 * @typedef {ReturnType<typeof visualGateFixture>} Fixture
 * @typedef {Fixture['manifest']} Manifest
 */
/** @type {Array<[string, (manifest: Manifest, fixture: Fixture) => void, string?]>} */
export const invalidWebCaptures = [
  [
    'other route assertion',
    m => {
      m.captures[0].assertion.id = 'route-render:marketing-home-render';
    },
    links,
  ],
  [
    'two desktop contexts',
    (m, { artifactDir }) => {
      m.viewports.mobile = m.viewports.desktop;
      m.browser.viewports.mobile = m.viewports.desktop;
      writeFileSync(join(artifactDir, m.captures[1].path), screenshots.desktop);
    },
  ],
  [
    'dropped native screens',
    (_, { routing }) => {
      routing.files.push('apps/ios/JovieMac/MacApprovalPreview.swift');
    },
    links,
  ],
  [
    'skipped review',
    (_, { routing }) => {
      routing.review_status = 'skipped';
    },
  ],
  [
    'unavailable review',
    (_, { routing }) => {
      routing.review_status = 'unavailable';
    },
  ],
  [
    'missing assertion identity',
    m => {
      delete m.captures[0].assertion.id;
    },
  ],
  [
    'inconsistent viewport',
    m => {
      m.browser.viewports = {
        ...m.browser.viewports,
        desktop: viewports.mobile,
      };
    },
  ],
  [
    'wrong schema',
    m => {
      m.schema = 'unknown';
    },
  ],
  [
    'incomplete skip',
    (_, { routing }) => {
      Object.assign(routing, routingFixture(routing.head_sha));
      delete routing.files;
    },
  ],
  [
    'missing base on skip',
    (_, { routing }) => {
      Object.assign(routing, routingFixture(routing.head_sha));
      routing.merge_base_available = false;
    },
  ],
  [
    'malformed URL',
    m => {
      m.captures[0].observed.finalUrl = 'invalid';
    },
  ],
  [
    'source',
    m => {
      m.sourceSha = 'c'.repeat(40);
    },
  ],
  [
    'fixture',
    m => {
      m.fixture.revision = 'c'.repeat(40);
    },
  ],
  [
    'build',
    m => {
      m.artifact.revision = 'c'.repeat(40);
    },
  ],
  [
    'assertion',
    m => {
      m.captures[0].assertion.preserved = false;
    },
  ],
  [
    'detail',
    m => {
      m.captures[0].observed.selectedContact = '';
    },
  ],
  [
    'mobile',
    m => {
      m.captures.pop();
      delete m.viewports.mobile;
    },
  ],
  [
    'route',
    m => {
      m.routes = ['/'];
      for (const c of m.captures) c.route = '/';
    },
  ],
  [
    'screenshot',
    m => {
      m.captures[0].path = m.captures[1].path;
    },
  ],

  [
    'late page error',
    m => {
      m.captures[0].observed.runtimeFailures.push({
        type: 'page-error',
        message: 'synthetic failure',
      });
    },
  ],
  [
    'missing runtime record',
    m => {
      delete m.captures[0].observed.runtimeFailures;
    },
  ],
  [
    'unexpected status',
    m => {
      m.captures[0].observed.statusCode = 500;
    },
  ],
  [
    'sign-in redirect',
    m => {
      m.captures[0].observed.finalUrl = baseUrl + '/signin';
    },
    home,
  ],
  [
    'wrong origin',
    m => {
      m.captures[0].observed.finalUrl = 'http://127.0.0.1:3200/app/contacts';
    },
  ],
  [
    'wrong link',
    m => {
      m.captures[0].observed.selectedLink = 'Other';
    },
    links,
  ],
  [
    'missing inspector',
    m => {
      delete m.captures[0].observed.state;
    },
    links,
  ],
  [
    'missing viewport',
    m => {
      delete m.viewports.mobile;
    },
  ],
  [
    'truncated PNG',
    (m, { artifactDir }) => {
      const path = join(artifactDir, m.captures[0].path);
      writeFileSync(path, readFileSync(path).subarray(0, 34));
    },
  ],
  [
    'mobile pixels as desktop',
    (m, { artifactDir }) => {
      writeFileSync(join(artifactDir, m.captures[0].path), screenshots.mobile);
    },
  ],
  [
    'missing review outcome',
    (_, { routing }) => {
      delete routing.review_status;
    },
  ],
  [
    'false skip',
    (_, { routing }) => {
      Object.assign(routing, routeChangedFiles([]));
    },
    links,
  ],
  [
    'misrouted changes',
    (_, { routing }) => {
      routing.files = [links];
    },
  ],
];

/** @type {Array<[string, (manifest: Manifest) => void, string?]>} */
export const validWebCaptures = [
  [
    'Storybook on its own port',
    m => {
      for (const c of m.captures) {
        const url = new URL(c.route, 'http://127.0.0.1:6016');
        c.observed.finalUrl = url.href;
        c.observed.storyId = url.searchParams.get('id');
      }
    },
    'apps/web/components/features/onboarding/OnboardingMessageRecoveryRow.tsx',
  ],
  [
    'authenticated background fetch',
    m => {
      m.captures[0].observed.runtimeFailures.push({
        type: 'http-5xx',
        status: 503,
        url: baseUrl + '/api/background',
      });
    },
  ],
  ['selected Links inspector', () => {}, links],
  ['public homepage', () => {}, home],
  [
    'documented waitlist redirect',
    m => {
      for (const c of m.captures)
        c.observed.finalUrl = baseUrl + '/claim?plan=pro';
    },
    'apps/web/app/waitlist/page.tsx',
  ],
  [
    'expected 404',
    m => {
      for (const c of m.captures) c.observed.statusCode = 404;
    },
    'apps/web/app/not-found.tsx',
  ],
];
