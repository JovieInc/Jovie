import { describe, expect, it } from 'vitest';
import { FetchError } from '@/lib/queries/fetch';
import {
  isPixelAccessDeniedError,
  resolveAdPixelsSectionPhase,
  resolveSettingsAdPixelsPlanState,
} from './useSettingsAdPixelsAccess';

describe('resolveAdPixelsSectionPhase', () => {
  const base = {
    pixelsQueryEnabled: true,
    isPlanLoading: false,
    isPlanError: false,
    isPixelsPending: false,
    pixelsFetched: true,
    isPixelsError: false,
    pixelsError: null,
    canAccess: true,
  };

  it('stays on the upgrade gate when the pixels query is disabled', () => {
    expect(
      resolveAdPixelsSectionPhase({ ...base, pixelsQueryEnabled: false })
    ).toBe('gated');
  });

  it('leaves the loading skeleton after the fetch settles', () => {
    expect(
      resolveAdPixelsSectionPhase({
        ...base,
        pixelsFetched: false,
        isPixelsPending: false,
      })
    ).toBe('ready');
  });

  it('maps forbidden responses back to the upgrade gate', () => {
    expect(
      resolveAdPixelsSectionPhase({
        ...base,
        isPixelsError: true,
        pixelsError: new FetchError('forbidden', 403),
      })
    ).toBe('gated');
  });
});

describe('resolveSettingsAdPixelsPlanState', () => {
  it('enables pixels immediately when isPro is overridden true', () => {
    expect(
      resolveSettingsAdPixelsPlanState({
        isProOverride: true,
        canAccessAdPixels: false,
        isPlanLoading: true,
        isPlanError: false,
      })
    ).toEqual({
      canAccess: true,
      pixelsQueryEnabled: true,
      isPlanLoading: false,
    });
  });

  it('still enables pixels when billing fails but isPro is overridden true', () => {
    expect(
      resolveSettingsAdPixelsPlanState({
        isProOverride: true,
        canAccessAdPixels: false,
        isPlanLoading: false,
        isPlanError: true,
      })
    ).toEqual({
      canAccess: true,
      pixelsQueryEnabled: true,
      isPlanLoading: false,
    });
  });

  it('gates pixels immediately when isPro is overridden false', () => {
    expect(
      resolveSettingsAdPixelsPlanState({
        isProOverride: false,
        canAccessAdPixels: true,
        isPlanLoading: true,
        isPlanError: false,
      })
    ).toEqual({
      canAccess: false,
      pixelsQueryEnabled: false,
      isPlanLoading: false,
    });
  });
});

describe('isPixelAccessDeniedError', () => {
  it('matches fetch failures with a 403 status', () => {
    expect(isPixelAccessDeniedError(new FetchError('no', 403))).toBe(true);
    expect(isPixelAccessDeniedError(new Error('nope'))).toBe(false);
  });
});
