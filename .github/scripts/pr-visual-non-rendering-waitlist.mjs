// JOV-17805: golden-path admission returns an admit/hold decision and renders
// nothing. The waitlist and claim pages that show the outcome stay capture
// inputs; the admission server tests cover the decision itself.
export const WAITLIST_ADMISSION_FILES = [
  'apps/web/lib/waitlist/admission-evidence.server.ts',
  'apps/web/lib/waitlist/golden-path-admission.server.ts',
];
