import {
  BASELINE_SCHEMA,
  COMMISSIONING_SCHEMA,
  QUALIFICATION,
} from '../../golden-path-commissioning.mjs';

export const uncommissioned = {
  schema: COMMISSIONING_SCHEMA,
  qualification: QUALIFICATION,
  state: 'uncommissioned',
  decision: {
    authority: 'Tim White',
    date: '2026-12-06',
    reason:
      'Pre-MVP whole-flow qualification has no accepted production baseline.',
  },
  acceptedBaseline: null,
};
export const acceptedBaseline = {
  schema: BASELINE_SCHEMA,
  qualification: QUALIFICATION,
  candidateSha: 'a'.repeat(40),
  deploymentId: 'dpl_fixture',
  environment: 'production',
  outcome: 'passed',
  verifiedAt: '2026-12-06T10:00:00Z',
  acceptedAt: '2026-12-06T11:00:00Z',
  acceptedBy: 'product-guarantee-acceptance',
  stagingRunUrl: 'https://github.com/JovieInc/Jovie/actions/runs/11',
  journeyRunUrl: 'https://github.com/JovieInc/Jovie/actions/runs/12',
  productionRunUrl: 'https://github.com/JovieInc/Jovie/actions/runs/13',
};
export const commissioned = {
  ...uncommissioned,
  state: 'commissioned',
  acceptedBaseline,
};
