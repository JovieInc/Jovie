import { describe, expect, it } from 'vitest';
import {
  type ConeEvidence,
  type ConeRequirementId,
  describeAcquisitionBlock,
  evaluateAcquisitionEligibility,
  OUTREACH_ONLY_REQUIREMENT_IDS,
  REVENUE_CONE_REQUIREMENTS,
  SIGNUP_ADMISSION_REQUIREMENT_IDS,
  signupAdmissionVerdict,
  unknownAcquisitionEligibility,
} from './eligibility';

const NOW = new Date('2026-10-03T18:00:00.000Z');
const HOUR = 60 * 60_000;

function receipt(
  requirement: ConeRequirementId,
  overrides: Partial<ConeEvidence> = {}
): ConeEvidence {
  return {
    detail: 'ok',
    maxAgeMs: 24 * HOUR,
    observedAt: new Date(NOW.getTime() - HOUR).toISOString(),
    ref: null,
    requirement,
    source: `test:${requirement}`,
    status: 'green',
    ...overrides,
  };
}

function allGreen(): ConeEvidence[] {
  return REVENUE_CONE_REQUIREMENTS.map(requirement => receipt(requirement.id));
}

function withReceipt(next: ConeEvidence): ConeEvidence[] {
  return [
    ...allGreen().filter(item => item.requirement !== next.requirement),
    next,
  ];
}

describe('evaluateAcquisitionEligibility', () => {
  it('blocks outreach until the would-they-buy test passes', () => {
    const missing = evaluateAcquisitionEligibility({
      evidence: allGreen().filter(
        item => item.requirement !== 'buyer_would_pay'
      ),
      now: NOW,
    });
    expect(missing.eligible).toBe(false);
    expect(missing.firstBlocker?.id).toBe('buyer_would_pay');

    const noPay = evaluateAcquisitionEligibility({
      evidence: withReceipt(
        receipt('buyer_would_pay', {
          detail: 'Latest completed main run concluded failure.',
          status: 'red',
        })
      ),
      now: NOW,
    });
    expect(noPay.verdict).toBe('BLOCKED');
    expect(noPay.firstBlocker?.id).toBe('buyer_would_pay');
    // It sits after the product surfaces, so a broken surface is worked first.
    const ids = REVENUE_CONE_REQUIREMENTS.map(requirement => requirement.id);
    expect(ids.indexOf('buyer_would_pay')).toBeGreaterThan(
      ids.indexOf('profile_truth')
    );
  });

  it('is eligible only when every cone requirement is green and current', () => {
    const result = evaluateAcquisitionEligibility({
      evidence: allGreen(),
      now: NOW,
    });
    expect(result.eligible).toBe(true);
    expect(result.verdict).toBe('ELIGIBLE');
    expect(result.firstBlocker).toBeNull();
    expect(result.policy.outboundAcquisition).toBe('allowed');
    expect(result.policy.inbound).toBe('serve');
  });

  it('blocks on a red receipt and names the owner and next action', () => {
    const result = evaluateAcquisitionEligibility({
      evidence: withReceipt(
        receipt('payment_entitlement', {
          detail: 'Golden Path failed',
          source: 'github:golden-path-nightly.yml@main',
          status: 'red',
        })
      ),
      now: NOW,
    });
    expect(result.eligible).toBe(false);
    expect(result.verdict).toBe('BLOCKED');
    expect(result.firstBlocker?.id).toBe('payment_entitlement');
    expect(result.firstBlocker?.owner).toContain('JOV-7192');
    expect(result.firstBlocker?.explanation).toContain(
      'github:golden-path-nightly.yml@main: red - Golden Path failed'
    );
    expect(result.policy.outboundAcquisition).toBe('blocked');
    expect(result.policy.instruction).toContain(
      'Do not recommend outbound acquisition'
    );
  });

  it('reports the earliest journey blocker first', () => {
    const evidence = allGreen().map(item =>
      item.requirement === 'activation' || item.requirement === 'claim'
        ? { ...item, status: 'red' as const }
        : item
    );
    const result = evaluateAcquisitionEligibility({ evidence, now: NOW });
    expect(result.blockers.map(item => item.id)).toEqual([
      'claim',
      'activation',
    ]);
    expect(result.firstBlocker?.id).toBe('claim');
  });

  it('fails closed when a requirement has no evidence', () => {
    const result = evaluateAcquisitionEligibility({
      evidence: allGreen().filter(item => item.requirement !== 'entry'),
      now: NOW,
    });
    expect(result.eligible).toBe(false);
    expect(result.verdict).toBe('UNKNOWN');
    expect(result.firstBlocker?.id).toBe('entry');
    expect(result.firstBlocker?.explanation).toBe(
      'No evidence source reported a receipt.'
    );
  });

  it('treats a stale, undated, or future green receipt as unknown', () => {
    for (const observedAt of [
      new Date(NOW.getTime() - 25 * HOUR).toISOString(),
      null,
      'not-a-date',
      new Date(NOW.getTime() + HOUR).toISOString(),
    ]) {
      const result = evaluateAcquisitionEligibility({
        evidence: withReceipt(receipt('profile_truth', { observedAt })),
        now: NOW,
      });
      expect(result.eligible).toBe(false);
      expect(result.firstBlocker?.id).toBe('profile_truth');
      expect(result.firstBlocker?.status).toBe('unknown');
    }
    const stale = evaluateAcquisitionEligibility({
      evidence: withReceipt(
        receipt('profile_truth', {
          observedAt: new Date(NOW.getTime() - 25 * HOUR).toISOString(),
        })
      ),
      now: NOW,
    });
    expect(stale.firstBlocker?.explanation).toContain('green but stale');
  });

  it('takes the worst of several sources for one requirement', () => {
    const result = evaluateAcquisitionEligibility({
      evidence: [
        ...allGreen(),
        receipt('profile_truth', { source: 'second', status: 'unknown' }),
      ],
      now: NOW,
    });
    expect(result.verdict).toBe('UNKNOWN');
    expect(result.firstBlocker?.evidence).toHaveLength(2);
  });

  it('turns eligible again without a toggle once evidence recovers', () => {
    const red = withReceipt(receipt('claim', { status: 'red' }));
    expect(
      evaluateAcquisitionEligibility({ evidence: red, now: NOW }).eligible
    ).toBe(false);
    expect(
      evaluateAcquisitionEligibility({ evidence: allGreen(), now: NOW })
        .eligible
    ).toBe(true);
  });
});

describe('unknownAcquisitionEligibility', () => {
  it('is never eligible and explains why', () => {
    const result = unknownAcquisitionEligibility(NOW, 'composer crashed');
    expect(result.eligible).toBe(false);
    expect(result.verdict).toBe('UNKNOWN');
    expect(result.blockers).toHaveLength(REVENUE_CONE_REQUIREMENTS.length);
    expect(result.firstBlocker?.explanation).toContain('composer crashed');
  });
});

describe('describeAcquisitionBlock', () => {
  it('summarizes the first blocker for logs and ramp reasons', () => {
    const result = evaluateAcquisitionEligibility({
      evidence: withReceipt(receipt('entry', { status: 'red' })),
      now: NOW,
    });
    expect(describeAcquisitionBlock(result)).toMatch(
      /^ACQUISITION_ELIGIBLE is false \(BLOCKED\): first blocker entry is red\./
    );
    expect(
      describeAcquisitionBlock(
        evaluateAcquisitionEligibility({ evidence: allGreen(), now: NOW })
      )
    ).toBe('ACQUISITION_ELIGIBLE: the Pro cone is green.');
  });
});

describe('signupAdmissionVerdict (Tim, 2026-12-22: open signups)', () => {
  const outreachOnly = new Set<ConeRequirementId>(
    OUTREACH_ONLY_REQUIREMENT_IDS
  );
  // Today's production shape: every signup receipt green, the seven
  // outreach-only receipts missing (buyer eval never run, commerce reader unwired).
  function signupGreenOnly(): ConeEvidence[] {
    return allGreen().filter(item => !outreachOnly.has(item.requirement));
  }

  it('splits the 15 requirements into 8 signup and 7 outreach-only', () => {
    expect(SIGNUP_ADMISSION_REQUIREMENT_IDS).toEqual([
      'entry',
      'auth_signup',
      'claim',
      'profile_truth',
      'offer_checkout',
      'activation',
      'payment_entitlement',
      'instrumentation',
    ]);
    expect(
      SIGNUP_ADMISSION_REQUIREMENT_IDS.length +
        OUTREACH_ONLY_REQUIREMENT_IDS.length
    ).toBe(REVENUE_CONE_REQUIREMENTS.length);
  });

  it('admits a new artist when the signup checks pass and the other 7 do not', () => {
    const report = evaluateAcquisitionEligibility({
      evidence: signupGreenOnly(),
      now: NOW,
    });
    expect(signupAdmissionVerdict(report)).toBe('ELIGIBLE');
    const redCommerce = evaluateAcquisitionEligibility({
      evidence: [
        ...signupGreenOnly(),
        receipt('buyer_would_pay', { status: 'red' }),
        receipt('commerce_canary', { status: 'red' }),
      ],
      now: NOW,
    });
    expect(redCommerce.verdict).toBe('BLOCKED');
    expect(signupAdmissionVerdict(redCommerce)).toBe('ELIGIBLE');
  });

  it('keeps outreach blocked until all 15 pass', () => {
    const report = evaluateAcquisitionEligibility({
      evidence: signupGreenOnly(),
      now: NOW,
    });
    expect(report.eligible).toBe(false);
    expect(report.policy.outboundAcquisition).toBe('blocked');
    const all = evaluateAcquisitionEligibility({
      evidence: allGreen(),
      now: NOW,
    });
    expect(all.policy.outboundAcquisition).toBe('allowed');
    expect(signupAdmissionVerdict(all)).toBe('ELIGIBLE');
  });

  it.each(SIGNUP_ADMISSION_REQUIREMENT_IDS)(
    'waitlists the artist when %s is red, stale or missing',
    id => {
      const others = signupGreenOnly().filter(item => item.requirement !== id);
      const red = evaluateAcquisitionEligibility({
        evidence: [...others, receipt(id, { status: 'red' })],
        now: NOW,
      });
      expect(signupAdmissionVerdict(red)).toBe('BLOCKED');
      const stale = evaluateAcquisitionEligibility({
        evidence: [
          ...others,
          receipt(id, {
            observedAt: new Date(NOW.getTime() - 48 * HOUR).toISOString(),
          }),
        ],
        now: NOW,
      });
      expect(signupAdmissionVerdict(stale)).toBe('UNKNOWN');
      const missing = evaluateAcquisitionEligibility({
        evidence: others,
        now: NOW,
      });
      expect(signupAdmissionVerdict(missing)).toBe('UNKNOWN');
    }
  );

  it('fails closed on a missing, malformed or duplicated report', () => {
    expect(signupAdmissionVerdict(null)).toBe('UNKNOWN');
    expect(
      signupAdmissionVerdict({ eligible: false, verdict: 'ELIGIBLE' })
    ).toBe('UNKNOWN');
    expect(
      signupAdmissionVerdict({ eligible: false, verdict: 'BLOCKED' })
    ).toBe('BLOCKED');
    const report = evaluateAcquisitionEligibility({
      evidence: signupGreenOnly(),
      now: NOW,
    });
    expect(
      signupAdmissionVerdict({
        ...report,
        requirements: [
          ...report.requirements,
          { ...report.requirements[0], status: 'green' as const },
        ],
      })
    ).toBe('UNKNOWN');
    expect(
      signupAdmissionVerdict(unknownAcquisitionEligibility(NOW, 'down'))
    ).toBe('UNKNOWN');
  });
});
