// JOV-17805: golden-path admission returns an admit/hold decision and renders
// nothing. The waitlist and claim pages that show the outcome stay capture
// inputs; the admission server tests cover the decision itself.
export const WAITLIST_ADMISSION_FILES = [
  'apps/web/lib/waitlist/access-request.ts',
  'apps/web/lib/waitlist/admission-evidence.server.ts',
  'apps/web/lib/waitlist/cohort-learnings.ts',
  'apps/web/lib/waitlist/entry-values.ts',
  'apps/web/lib/waitlist/golden-path-admission.server.ts',
  'apps/web/lib/waitlist/golden-path-admission.ts',
  'apps/web/lib/waitlist/held-admission.ts',
  'apps/web/lib/waitlist/pending-scores.ts',
];

// JOV-17805: the signup readiness checks behind that decision, the claim that
// asks for it, and the hook that retries the claim and navigates (with the
// component that only mounts that hook on /waitlist). None has markup;
// OnboardingShell, which shows the claim state, stays a capture input.
export const SIGNUP_READINESS_FILES = [
  'apps/web/app/waitlist/ReturningAdmissionCheck.tsx',
  'apps/web/components/features/onboarding/useOnboardingClaim.ts',
  'apps/web/lib/acquisition/eligibility-refresh.server.ts',
  'apps/web/lib/acquisition/eligibility.server.ts',
  'apps/web/lib/acquisition/revenue-path-evidence.ts',
  'apps/web/lib/onboarding/claim-waitlist-receipt.ts',
];
