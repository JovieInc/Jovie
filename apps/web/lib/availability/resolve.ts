/**
 * Availability resolver (JOV-17788, parent JOV-17787).
 *
 * Decides one thing: whether a door (a capability, a public route or a nav
 * item) may be shown at all, given the day-zero baseline and certification.
 * It never grants anything. Its answer is composed with the gates that exist
 * today (entitlements, publication, indexability, holds), and it can only
 * narrow them:
 *
 * - A door in the baseline (reachable on the served build at baseline time)
 *   is grandfathered: it keeps exactly its existing access, whatever
 *   certification says. Certification failures on it open repairs, not hides.
 * - A core door (sign-up, sign-in, checkout, billing) is never hidden; its
 *   gate is the release canary, not exposure (OPERATING_SYSTEM.md §1.16).
 * - Any other known door is hidden until certification says `certified`;
 *   `certified` still only means "existing gates decide", so a certified
 *   staff-only or unlisted door stays staff-only or unlisted.
 * - An unknown door fails closed.
 *
 * Nothing calls this yet: wiring nav, routes and menus is JOV-17792.
 */

export const DOOR_KINDS = ['capability', 'route', 'nav'] as const;
export type DoorKind = (typeof DOOR_KINDS)[number];
export type DoorId = `${DoorKind}:${string}`;

export type CertificationVerdict = 'certified' | 'not-certified' | 'unknown';

/** Read side of the certification ledger (filled in by JOV-17789). */
export interface CertificationVerdictSource {
  verdict(door: DoorId): CertificationVerdict;
}

/** Until the ledger exists, nothing is certified, which only affects new doors. */
export const NO_CERTIFICATION_EVIDENCE: CertificationVerdictSource = {
  verdict: () => 'unknown',
};

export interface AvailabilityBaseline {
  readonly schema: 'jovie-availability-baseline/v1';
  /** Served build the baseline was taken from. */
  readonly servedBuild: string;
  readonly generatedAt: string;
  readonly grandfathered: readonly DoorId[];
}

export type AvailabilityDecision =
  | {
      readonly exposure: 'existing-gates';
      readonly reason: 'grandfathered' | 'core' | 'certified';
    }
  | {
      readonly exposure: 'hidden';
      readonly reason:
        | 'not-certified'
        | 'certification-unknown'
        | 'unknown-door';
    };

export interface AvailabilityContext {
  /** Every door the current build knows about (fails closed outside it). */
  readonly knownDoors: ReadonlySet<DoorId>;
  readonly baseline: AvailabilityBaseline;
  readonly certification: CertificationVerdictSource;
  /** Doors that may never be hidden by certification. */
  readonly coreDoors?: ReadonlySet<DoorId>;
}

export function isDoorId(value: string): value is DoorId {
  const kind = value.slice(0, value.indexOf(':'));
  return (
    (DOOR_KINDS as readonly string[]).includes(kind) &&
    value.length > kind.length + 1
  );
}

export function doorId(kind: DoorKind, key: string): DoorId {
  if (!key) throw new Error(`empty ${kind} door key`);
  return `${kind}:${key}`;
}

export function resolveAvailability(
  door: DoorId,
  context: AvailabilityContext
): AvailabilityDecision {
  if (context.coreDoors?.has(door)) {
    return { exposure: 'existing-gates', reason: 'core' };
  }
  if (!context.knownDoors.has(door)) {
    return { exposure: 'hidden', reason: 'unknown-door' };
  }
  if (context.baseline.grandfathered.includes(door)) {
    return { exposure: 'existing-gates', reason: 'grandfathered' };
  }
  const verdict = context.certification.verdict(door);
  if (verdict === 'certified') {
    return { exposure: 'existing-gates', reason: 'certified' };
  }
  return {
    exposure: 'hidden',
    reason:
      verdict === 'not-certified' ? 'not-certified' : 'certification-unknown',
  };
}

/**
 * The same decision in the shape of an OpenFeature boolean evaluation
 * (`value`, `reason`, `variant`), so the resolver can sit behind the Vercel
 * `flags` SDK or any OpenFeature provider later. `value: true` means "no
 * extra gate from availability"; it never means "visible".
 */
export function toFlagEvaluation(decision: AvailabilityDecision): {
  readonly value: boolean;
  readonly variant: AvailabilityDecision['exposure'];
  readonly reason: 'STATIC' | 'TARGETING_MATCH' | 'DEFAULT' | 'ERROR';
  readonly flagMetadata: { readonly availabilityReason: string };
} {
  const value = decision.exposure === 'existing-gates';
  const reason =
    decision.reason === 'unknown-door'
      ? 'ERROR'
      : decision.reason === 'certified'
        ? 'TARGETING_MATCH'
        : decision.reason === 'certification-unknown'
          ? 'DEFAULT'
          : 'STATIC';
  return {
    value,
    variant: decision.exposure,
    reason,
    flagMetadata: { availabilityReason: decision.reason },
  };
}
