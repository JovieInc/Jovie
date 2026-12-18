/**
 * Surface paywall rules — one verdict, presented per surface.
 *
 * The verdict (`./verdict.ts`) decides; this module only presents. Every
 * surface gets the same code, plan and usage numbers, rendered the way that
 * surface should gate (canon/ENTITLEMENTS.md § Surface rules):
 *
 * | surface         | presentation                                                |
 * | --------------- | ----------------------------------------------------------- |
 * | web             | point-of-use lock or usage banner with one UpgradeButton    |
 * | api, mcp        | HTTP status + structured ActionError-shaped body            |
 * | cli             | one plain-text line + upgrade hint; JSON body under --json  |
 * | chat, mobile    | locked tool payload, one upgrade CTA per assistant message  |
 * | ios             | structured error + handoff to web billing (no in-app pitch) |
 * | public, email   | hidden: never show a creator's paywall to their fans        |
 *
 * Client-safe: no I/O.
 */

import { getPlanDisplayName } from './registry';
import {
  type EntitlementSurface,
  type EntitlementVerdict,
  isNumericEntitlement,
} from './verdict';

type Denied = Extract<EntitlementVerdict, { allowed: false }>;

export interface EntitlementErrorBody {
  readonly error: {
    readonly code: Denied['code'];
    readonly messageKey: string;
    readonly message: string;
    readonly retryable: boolean;
    readonly gate: Denied['key'];
    readonly upgrade?: {
      readonly eligible: boolean;
      readonly planId: string | null;
      readonly routeRef?: string;
    };
    readonly quota?: { readonly used: number; readonly limit: number | null };
  };
}

export type EntitlementPresentation =
  | {
      readonly surface: 'api' | 'mcp';
      readonly status: 402 | 429 | 503;
      readonly body: EntitlementErrorBody;
    }
  | {
      readonly surface: 'cli';
      readonly status: 402 | 429 | 503;
      readonly text: string;
      readonly body: EntitlementErrorBody;
    }
  | {
      readonly surface: 'chat' | 'mobile-chat';
      readonly payload: {
        readonly success: true;
        readonly locked: true;
        readonly gate: Denied['key'];
        readonly code: Denied['code'];
        readonly reason: string;
        readonly plan_required: string | null;
        readonly upgrade_cta: string | null;
        readonly summary: string;
      };
    }
  | {
      readonly surface: 'web';
      /** `lock` for features, `usage-limit` for quotas, `retry` for billing outages. */
      readonly kind: 'lock' | 'usage-limit' | 'retry';
      readonly message: string;
      readonly upgradePlanId: string | null;
    }
  | {
      readonly surface: 'ios';
      readonly body: EntitlementErrorBody;
      readonly handoff: { readonly target: 'settings.billing' } | null;
    }
  | { readonly surface: 'email' | 'public-profile'; readonly kind: 'hidden' };

/** Human label for a gate in copy; falls back to a readable key. */
export function gateLabel(key: Denied['key']): string {
  return (
    GATE_LABELS[key] ??
    key
      .replace(/^can(Access)?/u, '')
      .replace(/([A-Z])/gu, ' $1')
      .trim()
  );
}

const GATE_LABELS: Partial<Record<Denied['key'], string>> = {
  aiWeeklyMessageLimit: 'Weekly AI messages',
  aiRetouchDailyLimit: 'AI retouching',
  aiPitchGenPerRelease: 'AI pitch generation',
  contactsLimit: 'Saved contacts',
  chatFileUploadLimit: 'Chat file uploads',
  profileMonitoringLimit: 'Profile monitoring',
  analyticsRetentionDays: 'Analytics history',
  canAccessMerchCreation: 'Merch creation',
  canAccessTasksWorkspace: 'Tasks',
  canGenerateReleasePlans: 'Release plan generation',
  canGenerateAlbumArt: 'Album art generation',
  canAccessAiRetouching: 'AI retouching',
  canExportContacts: 'Contact export',
  canAccessAdPixels: 'Ad pixels',
  canBeVerified: 'Verified badge',
  canAccessMetadataSubmissionAgent: 'Metadata submission agent',
  canAccessFutureReleases: 'Pre-release pages',
  canSendNotifications: 'Release emails',
};

export function denialMessage(verdict: Denied): string {
  const label = gateLabel(verdict.key);
  if (verdict.code === 'ENTITLEMENT_UNVERIFIED') {
    return `We couldn't confirm your plan just now. Try again in a moment.`;
  }
  const plan = verdict.upgrade?.planId
    ? getPlanDisplayName(verdict.upgrade.planId)
    : null;
  if (verdict.code === 'QUOTA_EXHAUSTED') {
    const limit = verdict.limit ?? 0;
    return plan
      ? `You've used ${limit} of ${limit} on ${label.toLowerCase()}. ${plan} raises the limit.`
      : `You've used ${limit} of ${limit} on ${label.toLowerCase()}. It resets with your next period.`;
  }
  return plan
    ? `${label} is part of ${plan}.`
    : `${label} isn't available on your plan.`;
}

function statusFor(verdict: Denied): 402 | 429 | 503 {
  if (verdict.code === 'ENTITLEMENT_UNVERIFIED') return 503;
  return verdict.upgrade?.eligible ? 402 : 429;
}

export function toEntitlementErrorBody(verdict: Denied): EntitlementErrorBody {
  const upgrade = verdict.upgrade
    ? {
        eligible: verdict.upgrade.eligible,
        planId: verdict.upgrade.planId,
        ...(verdict.upgrade.routeRef
          ? { routeRef: verdict.upgrade.routeRef }
          : {}),
      }
    : undefined;
  const quota =
    isNumericEntitlement(verdict.key) && verdict.used !== undefined
      ? { used: verdict.used, limit: verdict.limit ?? null }
      : undefined;
  return {
    error: {
      code: verdict.code,
      messageKey: `errors.entitlements.${verdict.code.toLowerCase()}`,
      message: denialMessage(verdict),
      retryable: verdict.retryable,
      gate: verdict.key,
      ...(upgrade ? { upgrade } : {}),
      ...(quota ? { quota } : {}),
    },
  };
}

type PresentationFor<
  S extends EntitlementSurface,
  P = EntitlementPresentation,
> = P extends { readonly surface: infer Shown }
  ? S extends Shown
    ? P
    : never
  : never;

/** Present a denied verdict for one surface. */
export function presentDenial<S extends EntitlementSurface>(
  verdict: Denied,
  surface: S
): PresentationFor<S>;
export function presentDenial(
  verdict: Denied,
  surface: EntitlementSurface
): EntitlementPresentation {
  const message = denialMessage(verdict);
  const planName = verdict.upgrade?.planId
    ? getPlanDisplayName(verdict.upgrade.planId)
    : null;

  switch (surface) {
    case 'api':
    case 'mcp':
      return {
        surface,
        status: statusFor(verdict),
        body: toEntitlementErrorBody(verdict),
      };
    case 'cli':
      return {
        surface,
        status: statusFor(verdict),
        text: planName
          ? `${message} Run \`jovie upgrade\` to see plans.`
          : message,
        body: toEntitlementErrorBody(verdict),
      };
    case 'chat':
    case 'mobile-chat':
      return {
        surface,
        payload: {
          success: true,
          locked: true,
          gate: verdict.key,
          code: verdict.code,
          reason: message,
          plan_required: verdict.upgrade?.planId ?? null,
          upgrade_cta: planName ? `Upgrade to ${planName}` : null,
          summary: message,
        },
      };
    case 'web':
      return {
        surface,
        kind:
          verdict.code === 'ENTITLEMENT_UNVERIFIED'
            ? 'retry'
            : verdict.code === 'QUOTA_EXHAUSTED'
              ? 'usage-limit'
              : 'lock',
        message,
        upgradePlanId: verdict.upgrade?.planId ?? null,
      };
    case 'ios':
      return {
        surface,
        body: toEntitlementErrorBody(verdict),
        handoff: verdict.upgrade?.eligible
          ? { target: 'settings.billing' }
          : null,
      };
    case 'email':
    case 'public-profile':
      return { surface, kind: 'hidden' };
  }
}
