// ci-lane: script-contract-vitest group=billing-mutation-journeys
import { describe, expect, it } from 'vitest';
import {
  assertJourneyFilesExist,
  criticalFilesForJourney,
  getBillingMutationJourney,
  listBillingMutationJourneyIds,
  loadBillingMutationJourneys,
  validateBillingMutationJourneys,
} from '../billing-mutation-journeys.mjs';

const REQUIRED_JOURNEYS = [
  'pay',
  'upgrade',
  'downgrade',
  'cancel',
  'resubscribe',
  'edit-card',
  'declined',
  'expired',
];

describe('billing-mutation-journeys', () => {
  const manifest = loadBillingMutationJourneys();

  it('loads schemaVersion 1 with all eight billing journeys', () => {
    expect(manifest.schemaVersion).toBe(1);
    expect(listBillingMutationJourneyIds(manifest)).toEqual(
      [...REQUIRED_JOURNEYS].sort()
    );
  });

  it('validates every critical and adjacent path exists under apps/web', () => {
    const result = validateBillingMutationJourneys(manifest);
    expect(result).toEqual({ ok: true });
  });

  it('declares a non-empty pay critical set first in sequencing notes', () => {
    expect(manifest.sequencing?.payFirstAfter).toBe(
      'alias-build-mismatch-clear'
    );
    const pay = getBillingMutationJourney(manifest, 'pay');
    expect(pay.enforceAfter).toBe('alias-build-mismatch-clear');
    const files = criticalFilesForJourney(pay);
    expect(files.length).toBeGreaterThanOrEqual(8);
    expect(files).toContain('apps/web/app/api/stripe/checkout/route.ts');
    expect(files).toContain(
      'apps/web/lib/stripe/webhooks/handlers/checkout-handler.ts'
    );
    expect(files).toContain('apps/web/lib/entitlements/server.ts');
  });

  it('keeps expired aligned with declined critical set', () => {
    const declined = criticalFilesForJourney(
      getBillingMutationJourney(manifest, 'declined')
    );
    const expired = criticalFilesForJourney(
      getBillingMutationJourney(manifest, 'expired')
    );
    expect(getBillingMutationJourney(manifest, 'expired').sameAs).toBe(
      'declined'
    );
    expect(expired).toEqual(declined);
  });

  it('rejects unknown journey ids', () => {
    expect(() => getBillingMutationJourney(manifest, 'nope')).toThrow(
      /Unknown billing mutation journey/
    );
  });

  it('reports missing files without throwing', () => {
    const { missing, present } = assertJourneyFilesExist([
      'apps/web/app/api/stripe/checkout/route.ts',
      'apps/web/does-not-exist.ts',
      'packages/ui/button.tsx',
    ]);
    expect(present).toContain('apps/web/app/api/stripe/checkout/route.ts');
    expect(missing.some(m => m.includes('does-not-exist'))).toBe(true);
    expect(missing.some(m => m.includes('must be under apps/web'))).toBe(true);
  });
});
