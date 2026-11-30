/** Versioned source-first continuation; setup and shell readiness are separate. */
export const ONBOARDING_FIRST_ACTION_MESSAGE_ID = 'onboarding:first-action:v1';
export const ONBOARDING_FIRST_VALUE_DEFINITION =
  'source_backed_private_draft_v1';

export const ONBOARDING_FIRST_VALUE_PROOF = {
  value_definition: ONBOARDING_FIRST_VALUE_DEFINITION,
  source_kind: 'release',
  artifact_kind: 'creator_document',
  intentional_action: 'save_preview',
} as const;
