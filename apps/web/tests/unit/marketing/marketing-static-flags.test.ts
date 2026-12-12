import { describe, expect, it } from 'vitest';
import { FEATURE_FLAGS } from '@/lib/flags/marketing-static';

describe('marketing static flags', () => {
  it('holds no presentation gate (launch/core marketing ships live)', () => {
    // §1.16: a marketing surface renders unconditionally or is deleted, so
    // no static `SHOW_*` gate may come back.
    expect(Object.keys(FEATURE_FLAGS)).toEqual([]);
  });

  it('is pure constants (no runtime env toggles)', () => {
    // Guards against reintroducing NEXT_PUBLIC_* env reads that would break
    // static marketing rendering. FEATURE_FLAGS must stay build-time constants.
    for (const value of Object.values(FEATURE_FLAGS)) {
      expect(typeof value).toBe('boolean');
    }
  });
});
