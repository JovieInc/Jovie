import { describe, expect, it } from 'vitest';
import * as navConstants from './nav-constants';

describe('public profile nav constants', () => {
  it('keeps the compact shell bottom reservation aligned with the public profile spec', () => {
    expect(navConstants.CONTENT_SAFE_AREA_BOTTOM_PADDING).toBe(
      'pb-[var(--profile-bottom-nav-height)]'
    );
  });

  it('exports no floating dock geometry once the tabs live in the page (JOV-17936)', () => {
    expect(Object.keys(navConstants)).toEqual([
      'CONTENT_SAFE_AREA_BOTTOM_PADDING',
    ]);
  });
});
