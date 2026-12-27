import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const PROFILE_COMPACT_SURFACE = join(
  process.cwd(),
  'components',
  'features',
  'profile',
  'templates',
  'ProfileCompactSurface.tsx'
);
const ALERTS_DIALOG = join(
  process.cwd(),
  'components',
  'features',
  'profile',
  'SubscriptionConfirmedBanner.tsx'
);

describe('ProfileCompactSurface subscribe composition', () => {
  it('renders one notification flow when the subscribe tab is active', () => {
    const contents = readFileSync(PROFILE_COMPACT_SURFACE, 'utf8');

    expect(contents).toMatch(
      /shouldRenderInteractiveOverlays\s*&&\s*activeVisiblePrimaryTab\s*!==\s*'subscribe'/
    );
    expect(contents).not.toMatch(
      /autoOpen=\{activeVisiblePrimaryTab === 'subscribe'\}/
    );
  });

  it('sizes the inline flow from the available panel height', () => {
    const contents = readFileSync(ALERTS_DIALOG, 'utf8');

    expect(contents).toContain('if (inline)');
    expect(contents).not.toMatch(/relative min-h-150/);
    expect(contents).not.toMatch(/touch-action:pan-y/);
  });
});
