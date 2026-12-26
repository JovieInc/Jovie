import { UPGRADE_ACTIVE_SUMMARY } from '@/app/onboarding/checkout/checkout-copy';
import { APP_ROUTES } from '@/constants/routes';
import type { UpgradeNextStep } from '@/lib/billing/upgrade-preview';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import {
  getPlanDisplayName,
  type PlanId,
  resolveCanonicalPlanId,
} from '@/lib/entitlements/registry';

export type PaidPlanId = Exclude<PlanId, 'free'>;
export type CheckoutSuccessView =
  | { readonly kind: 'pending'; readonly reason: 'session' | 'billing' }
  | {
      readonly kind: 'recovery';
      readonly reason: 'session_unconfirmed' | 'not_entitled' | 'activating';
    }
  | {
      readonly kind: 'success';
      readonly plan: PaidPlanId;
      readonly displayName: string;
      readonly paymentStatus: 'paid' | 'no_payment_required';
    };

export const CHECKOUT_PENDING_COPY = {
  title: 'Confirming checkout',
  subtitle: 'Checking your payment. This takes a few seconds.',
} as const;

export const CHECKOUT_RECOVERY_COPY = {
  title: 'Checkout not confirmed',
  subtitle: 'Check your billing details before trying another payment.',
  declinedTitle: "Payment didn't go through",
  openSessionSubtitle:
    'Nothing was charged. Your checkout is still open, so you can try again.',
} as const;

export function normalizeOpenCheckoutUrl(url: unknown): string | null {
  return typeof url === 'string' &&
    url.startsWith('https://checkout.stripe.com/')
    ? url
    : null;
}

/**
 * Post-checkout copy names only what the paid plan turns on today
 * (registry-gated and certified). Monitoring, opportunities and agentic fixes
 * are internal-only (PROFILE_SEARCH_MONITORING off), so they are not promised.
 */
export const ARTIST_VISIBILITY_ACTIVATION_COPY = {
  status: `You're on ${PRO_PLAN_DISPLAY_NAME}`,
  summary: UPGRADE_ACTIVE_SUMMARY,
} as const;

export function resolvePaidPlan(
  plan: string | null | undefined
): PaidPlanId | null {
  const canonical = resolveCanonicalPlanId(plan);
  return canonical && canonical !== 'free' ? canonical : null;
}

export function resolveCheckoutSuccessView(input: {
  readonly checkoutSessionId: string | null;
  readonly isSessionPlanPending: boolean;
  readonly validatedSessionPlan: PaidPlanId | null;
  readonly confirmationStatus: 'pending' | 'unconfirmed' | 'confirmed' | null;
  readonly paymentStatus: 'paid' | 'no_payment_required' | null;
}): CheckoutSuccessView {
  if (!input.checkoutSessionId) {
    return { kind: 'recovery', reason: 'not_entitled' };
  }
  if (
    input.confirmationStatus === 'pending' &&
    input.paymentStatus === 'paid'
  ) {
    return { kind: 'recovery', reason: 'activating' };
  }
  if (input.isSessionPlanPending) {
    return { kind: 'pending', reason: 'session' };
  }
  if (
    input.confirmationStatus === 'confirmed' &&
    input.validatedSessionPlan &&
    input.paymentStatus
  ) {
    return {
      kind: 'success',
      plan: input.validatedSessionPlan,
      displayName: getPlanDisplayName(input.validatedSessionPlan),
      paymentStatus: input.paymentStatus,
    };
  }
  return { kind: 'recovery', reason: 'session_unconfirmed' };
}

export function isArtistVisibilityPlan(plan: PaidPlanId): boolean {
  return plan === 'pro' || plan === 'trial';
}

export interface PaidSuccessAction {
  readonly label: string;
  readonly href: string;
}

/**
 * The one most useful step after paying (JOV-17982), and a quiet second one.
 * A chat upgrade goes back to its conversation; a buyer without a link claims
 * one; a page still waiting for proof opens the app; otherwise the countdown
 * page when a release is coming, else the artist's own page. An artist still
 * waiting for proof gets a quiet way to confirm it's them.
 */
export function resolvePaidSuccessActions(input: {
  readonly plan: PaidPlanId;
  readonly needsProfile: boolean;
  readonly proofPending?: boolean;
  readonly canOpenPage: boolean;
  readonly returnChatHref: string | null;
  readonly nextStep: UpgradeNextStep | null;
}): {
  readonly primary: PaidSuccessAction;
  readonly secondary: PaidSuccessAction | null;
} {
  const actions = resolvePaidSuccessActionsForPage(input);
  if (!input.proofPending || actions.secondary) return actions;
  return {
    primary: actions.primary,
    secondary: { label: "Confirm It's You", href: CLAIM_STATUS_HREF },
  };
}

function resolvePaidSuccessActionsForPage(input: {
  readonly plan: PaidPlanId;
  readonly needsProfile: boolean;
  readonly canOpenPage: boolean;
  readonly returnChatHref: string | null;
  readonly nextStep: UpgradeNextStep | null;
}): {
  readonly primary: PaidSuccessAction;
  readonly secondary: PaidSuccessAction | null;
} {
  const dashboard = { label: 'Open Jovie', href: APP_ROUTES.DASHBOARD };
  const page =
    input.canOpenPage && input.nextStep
      ? { label: 'Open Page', href: input.nextStep.pageHref }
      : null;
  if (input.returnChatHref) {
    return {
      primary: {
        label: 'Return To Your Conversation',
        href: input.returnChatHref,
      },
      secondary: page,
    };
  }
  if (input.needsProfile) {
    return {
      primary: { label: 'Claim Your Link', href: APP_ROUTES.START },
      secondary: null,
    };
  }
  if (!isArtistVisibilityPlan(input.plan)) {
    return {
      primary: { label: 'Open Chat', href: APP_ROUTES.CHAT },
      secondary: page,
    };
  }
  if (input.canOpenPage && input.nextStep) {
    return {
      primary: { label: input.nextStep.label, href: input.nextStep.href },
      secondary: input.nextStep.kind === 'countdown' ? page : dashboard,
    };
  }
  return { primary: dashboard, secondary: null };
}

export function shouldCelebratePaidSuccess(
  view: CheckoutSuccessView
): view is Extract<CheckoutSuccessView, { kind: 'success' }> {
  return view.kind === 'success';
}

export function resolveCheckoutSuccessCopy(input: {
  readonly view: CheckoutSuccessView;
  readonly needsProfile: boolean;
  readonly proofPending: boolean;
  readonly proofPendingTerms: string;
  readonly sessionStatus: string | null;
}): { readonly title: string; readonly subtitle: string } {
  const { view, needsProfile, proofPending, proofPendingTerms, sessionStatus } =
    input;
  if (view.kind === 'pending') {
    return CHECKOUT_PENDING_COPY;
  }
  if (view.kind === 'recovery') {
    if (view.reason === 'activating') {
      return {
        title: 'Payment received',
        subtitle: "We're turning your plan on. You can open Jovie now.",
      };
    }
    if (view.reason === 'session_unconfirmed' && sessionStatus !== 'open') {
      return {
        title: 'Checking your payment',
        subtitle:
          'Try again to check your payment. You don’t need to pay again.',
      };
    }
    return sessionStatus === 'open'
      ? {
          title: CHECKOUT_RECOVERY_COPY.declinedTitle,
          subtitle: CHECKOUT_RECOVERY_COPY.openSessionSubtitle,
        }
      : {
          title: CHECKOUT_RECOVERY_COPY.title,
          subtitle: CHECKOUT_RECOVERY_COPY.subtitle,
        };
  }
  const title = `You're on ${view.displayName}`;
  if (proofPending) return { title, subtitle: proofPendingTerms };
  if (needsProfile) {
    return { title, subtitle: 'Claim your link to put it to work.' };
  }
  return {
    title,
    subtitle: isArtistVisibilityPlan(view.plan)
      ? UPGRADE_ACTIVE_SUMMARY
      : 'Your plan is active.',
  };
}
