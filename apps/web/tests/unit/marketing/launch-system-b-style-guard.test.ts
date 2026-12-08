import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const pageSourcePath = 'app/(marketing)/launch/page.tsx';
const designSystemPath =
  'components/marketing/artist-profile/ArtistProfileLandingPage.css';
const launchVisibleSourcePaths = [
  pageSourcePath,
  'components/marketing/MarketingPhoneImage.tsx',
  'components/marketing/MarketingScreenshot.tsx',
] as const;

const forbiddenRouteVisualPatterns = [
  /\bstyle\s*=\s*\{/,
  /#[0-9a-fA-F]{3,8}/,
  /rgba?\(/,
  /hsla?\(/,
  /linear-gradient|radial-gradient/,
  /--linear-/,
  /\b(?:bg|border|text|ring|shadow|decoration)-\[/,
  /\b(?:rounded|text|h|w|max-w|min-h|tracking|leading|px|py|pt|pb|z)-\[/,
  /\b(?:emerald|fuchsia|amber|sky|indigo|orange|rose|cyan|violet|red|black|white)-(?:[0-9]|\[|\/)/,
  /[☰☷✉■☆✓×▶□]/,
  /&#(?:10024|9634|9654|9679);/,
] as const;

const forbiddenImportedDemoVisualPatterns = [
  /\bstyle\s*=\s*\{/,
  /#[0-9a-fA-F]{3,8}/,
  /rgba?\(/,
  /hsla?\(/,
  /linear-gradient|radial-gradient/,
  /\btransition-all\b/,
  /transform:\s*/,
  /translate(?:3d|X|Y)?\(/,
  /\b(?:[a-z-]+:)*-?translate(?:-[xy])?-[A-Za-z0-9_.\/[\]%-]+/,
  /\b(?:[a-z-]+:)*scale-[A-Za-z0-9_.\/[\]%-]+/,
  /<svg\b|<path\b|<rect\b/,
  /[☰☷✉■☆✓×▶□]/,
] as const;

const forbiddenLaunchCssPatterns = [
  /#[0-9a-fA-F]{3,8}/,
  /rgba?\(/,
  /hsla?\(/,
  /linear-gradient|radial-gradient/,
  /--linear-/,
  /letter-spacing:\s*-[^;]+/,
  /color-mix\(in oklab,\s*(?:white|black)\b/,
  /(?:background|color|border(?:-[^:]+)?|box-shadow|text-decoration-color):[^;]*(?<!-)\b(?:white|black)\b/,
] as const;

function extractLaunchCss(source: string): string {
  const start = source.indexOf(':where(.system-b-launch-page)');
  const nextSectionMarkers = [
    '/* ============================================\n   SYSTEM B SHARED MARKETING PRIMITIVES',
  ];
  const end = nextSectionMarkers
    .map(marker => source.indexOf(marker, start))
    .filter(index => index > start)
    .sort((a, b) => a - b)[0];

  expect(start, 'launch CSS block exists').toBeGreaterThanOrEqual(0);
  expect(
    end,
    'launch CSS block is bounded before the next section'
  ).toBeGreaterThan(start);

  return source.slice(start, end);
}

describe('launch page System B source contract', () => {
  it('keeps launch page visuals on named System B primitives', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');

    for (const pattern of forbiddenRouteVisualPatterns) {
      expect(source, `${pageSourcePath} matched ${pattern}`).not.toMatch(
        pattern
      );
    }
  });

  it('leads the release planning section with the artist outcome', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');

    expect(source).toContain("title='Plan your next release.'");
    expect(source).not.toMatch(/(?:title|eyebrow)[:=]\s*['"]AI\b/i);
  });

  it('does not publish the unsupported launch uplift statistic', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');

    expect(source).not.toContain('371%');
    expect(source).not.toContain('13.5%');
    expect(source).not.toContain('10.5%');
    expect(source).not.toContain('WordStream');
    expect(source).not.toContain('Omnisend');
  });

  it('keeps launch-visible imported demos on the same System B guardrails', () => {
    for (const sourcePath of launchVisibleSourcePaths) {
      const source = readFileSync(resolve(process.cwd(), sourcePath), 'utf8');

      for (const pattern of forbiddenImportedDemoVisualPatterns) {
        expect(source, `${sourcePath} matched ${pattern}`).not.toMatch(pattern);
      }
    }
  });

  it('keeps launch System B CSS within stable tokenized bounds', () => {
    const source = extractLaunchCss(
      readFileSync(resolve(process.cwd(), designSystemPath), 'utf8')
    );

    for (const pattern of forbiddenLaunchCssPatterns) {
      expect(source, `${designSystemPath} matched ${pattern}`).not.toMatch(
        pattern
      );
    }
  });

  it('shows the product through catalog captures, not hand-built app UI', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');

    for (const invented of [
      'ProfileMockup',
      'AiDemo',
      'MockBar',
      'system-b-launch-browser-frame',
      'system-b-launch-table',
      // Release titles and dates the hand-built tables used to invent.
      'Signals',
      'The Sound',
      'Fading Light',
      'Where It Goes',
      '2018',
      '2019',
      '2020',
      '2022',
    ]) {
      expect(source, `${pageSourcePath} still names ${invented}`).not.toContain(
        invented
      );
    }
    for (const scenarioId of [
      'template-profile-live-mobile',
      'dashboard-release-sidebar-platforms-desktop',
      'dashboard-audience-desktop',
    ]) {
      expect(source).toContain(`'${scenarioId}'`);
    }
  });
});
