import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const sourcePath = join(appRoot, 'app/[username]/not-found.tsx');
const designSystemPath = join(appRoot, 'styles/design-system.css');

const hashMark = String.fromCharCode(35);
const colorFunctionName = ['r', 'g', 'b', 'a'].join('');
const hardcodedHashColorPattern = new RegExp(`${hashMark}[\\da-fA-F]{3,8}\\b`);
const rawAlphaColorPattern = new RegExp(`${colorFunctionName}\\s*\\(`, 'i');
const rawColorMixPattern = /color-mix\(/i;
const gradientPattern = ['linear', 'gradient|radial', 'gradient'].join('-');
const rawGradientPattern = new RegExp(gradientPattern, 'i');
const rawVisualUtilityPattern =
  /\b(?:bg|border|text|ring|shadow|outline|rounded|h|w|max-w|min-h|min-w|tracking|leading|px|py|pt|pb)-\[/;
const negativeTrackingPattern = /\btracking-(?:tight|tighter)\b/;

describe('public profile not-found System B source tokens', () => {
  it('keeps the route free of route-local visual token drift', async () => {
    const source = await readFile(sourcePath, 'utf8');

    expect(source).not.toMatch(hardcodedHashColorPattern);
    expect(source).not.toMatch(rawAlphaColorPattern);
    expect(source).not.toMatch(rawColorMixPattern);
    expect(source).not.toMatch(rawGradientPattern);
    expect(source).not.toMatch(rawVisualUtilityPattern);
    expect(source).not.toMatch(negativeTrackingPattern);
    expect(source).not.toContain('style={{');
    // The one public 404: canonical frame and the shared 404 design; only
    // the copy (profile-miss) names the profile.
    expect(source).toContain('canonicalMarketingHeader');
    expect(source).not.toContain("headerVariant='minimal'");
    expect(source).toContain('NotFoundPageContent');
    expect(source).toContain("surface='root'");
    expect(source).not.toContain('next/headers');
    expect(source).toContain("variant = 'profile-miss'");
    expect(source).not.toContain('resolveNotFoundPathname');
  });

  it('backs the public profile not-found primitives with System B profile tokens', async () => {
    const css = await readFile(designSystemPath, 'utf8');
    const block = css.match(
      /SYSTEM B PUBLIC PROFILE NOT FOUND PRIMITIVES[\s\S]*?\/\* Inline entity links in public profile bio/
    )?.[0];
    const sharedActionBlock = block?.match(
      /:where\(\.system-b-public-profile-not-found-action\),[\s\S]*?\n\}/
    )?.[0];

    expect(block).toBeTruthy();
    expect(sharedActionBlock).toBeTruthy();
    expect(css).toContain('--space-11: 2.75rem;');
    expect(block).toContain('var(--profile-stage-bg)');
    expect(block).toContain('var(--profile-stage-overlay)');
    expect(block).toContain('var(--system-b-header-height)');
    expect(block).toContain('var(--system-b-text-primary)');
    expect(block).toContain('var(--profile-pearl-primary-bg)');
    expect(block).toContain('var(--profile-pearl-primary-fg)');
    expect(block).toContain('system-b-public-profile-not-found-actions');
    expect(block).toContain(
      'system-b-public-profile-not-found-action-secondary'
    );
    expect(sharedActionBlock).toContain('min-height: var(--space-11)');
    expect(sharedActionBlock).not.toContain('min-height: var(--space-10)');
    expect(block).toContain('var(--space-16)');
    expect(block).not.toMatch(hardcodedHashColorPattern);
    expect(block).not.toMatch(rawAlphaColorPattern);
    expect(block).not.toMatch(rawColorMixPattern);
    expect(block).not.toMatch(rawGradientPattern);
    expect(block).not.toContain('--linear-');
  });
});
