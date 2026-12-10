import { describe, expect, it } from 'vitest';
import { usesElectronPenTitlebarHeader } from './electron-pen-titlebar';

describe('usesElectronPenTitlebarHeader', () => {
  it('is true only for the Electron customer Pen rail without a route sidebar', () => {
    expect(
      usesElectronPenTitlebarHeader({
        isDesktop: true,
        penRail: true,
        isRouteSidebar: false,
        isDemoRoute: false,
      })
    ).toBe(true);
  });

  it('is true for the Electron operator Pen rail without a route sidebar', () => {
    expect(
      usesElectronPenTitlebarHeader({
        isDesktop: true,
        penRail: true,
        isRouteSidebar: false,
        isDemoRoute: false,
      })
    ).toBe(true);
  });

  it.each([
    { isDesktop: false },
    { penRail: false },
    { isRouteSidebar: true },
    { isDemoRoute: true },
  ] as const)('returns false when %j', overrides => {
    expect(
      usesElectronPenTitlebarHeader({
        isDesktop: true,
        penRail: true,
        isRouteSidebar: false,
        isDemoRoute: false,
        ...overrides,
      })
    ).toBe(false);
  });
});
