import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { postJsonBeacon } from '@/lib/tracking/json-beacon';
import {
  alertsOfferedKey,
  holdForAlerts,
  rememberAlertsOffered,
  reportAlertsSeen,
  reportHeldListen,
} from './alerts-first';

vi.mock('@/lib/tracking/json-beacon', () => ({ postJsonBeacon: vi.fn() }));

const newTab = () => sessionStorage.clear();

describe('alerts first for a returning fan', () => {
  beforeEach(() => {
    vi.mocked(postJsonBeacon).mockReset();
    window.history.replaceState({}, '', '/ivo-lindqvist/half-light');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('holds the page until the offer was seen, then never again for that artist', () => {
    expect(holdForAlerts('artist-1', true)).toBe(true);
    // Left before the button showed: still owed the offer next time.
    newTab();
    expect(holdForAlerts('artist-1', true)).toBe(true);
    rememberAlertsOffered('artist-1');
    // The same tab keeps showing the page the fan is on.
    expect(holdForAlerts('artist-1', true)).toBe(true);
    newTab();
    expect(holdForAlerts('artist-1', true)).toBe(false);
    expect(holdForAlerts('artist-2', true)).toBe(true);
  });

  it('never holds a page it could not remember showing', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(holdForAlerts('artist-1', true)).toBe(false);
    expect(() => rememberAlertsOffered('artist-1')).not.toThrow();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(holdForAlerts('artist-1', true)).toBe(false);
    expect(() => reportHeldListen()).not.toThrow();
  });

  it('ties a Listen tap to the held visit by a random id only', () => {
    holdForAlerts('artist-1', true);
    reportAlertsSeen();
    reportHeldListen();
    const [[url, seen], [, listened]] = vi.mocked(postJsonBeacon).mock.calls;
    expect(url).toBe('/api/journey/step');
    expect(seen).toEqual({
      returningFan: 'seen',
      visit: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(listened).toEqual({ ...(seen as object), returningFan: 'listened' });
  });

  it('counts nothing on an ordinary visit or once counting is over', () => {
    reportAlertsSeen();
    holdForAlerts('artist-1', false);
    reportAlertsSeen();
    reportHeldListen();
    expect(postJsonBeacon).not.toHaveBeenCalled();
    expect(localStorage.getItem(alertsOfferedKey('artist-1'))).toBeNull();
  });
});
