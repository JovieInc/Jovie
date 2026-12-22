export const CHECKOUT_CONTROL_CHECK_IDS = Object.freeze([
  'cone-checkout-cancel-truthful',
  'cone-checkout-failure-truthful',
  'checkout-controls-reset-readback',
]);

/**
 * Assign checks to their enclosing workflow job, not to a claim made by the
 * artifact itself. Both actors exercise signup, but paid owns the common checks.
 */
export function collectPreviewTrack(steps, track, jobStatus, target) {
  const controls = track === 'controls';
  return steps.flatMap(step => {
    if (step.kind === 'capabilities') {
      if (!Array.isArray(step.ids) || (controls && step.surface !== 'checkout'))
        return [];
      const ids = step.ids.filter(
        id => CHECKOUT_CONTROL_CHECK_IDS.includes(id) === controls
      );
      return ids.length ? [{ ...step, ids }] : [];
    }
    const ownsCheck =
      step.surface === 'checkout' &&
      CHECKOUT_CONTROL_CHECK_IDS.includes(step.id);
    if (ownsCheck !== controls) return [];
    const evidence = step.evidence;
    const matchesTarget =
      evidence?.environment === 'preview' &&
      evidence.deploymentId === target.deploymentId &&
      evidence.origin === target.origin &&
      evidence.harnessSha === target.harnessSha;
    if (!matchesTarget) {
      if (step.kind) return [];
      return [
        {
          ...step,
          status: 'blocked',
          failureClass: 'evidence',
          summary:
            'Checkout track evidence does not match the pinned Preview and harness',
        },
      ];
    }
    return [{ ...step, previewProducerStatus: jobStatus }];
  });
}

export function collectCertificationSteps(
  { production, paid, controls },
  env = process.env
) {
  const target = {
    deploymentId: env.PROD_CERT_PINNED_PREVIEW_DEPLOYMENT_ID,
    origin: env.PROD_CERT_PINNED_PREVIEW_ORIGIN,
    harnessSha: env.PROD_CERT_PREVIEW_HARNESS_SHA,
  };
  return [
    ...production.map(({ previewProducerStatus: _status, ...step }) => step),
    ...collectPreviewTrack(
      paid,
      'paid',
      env.PROD_CERT_PREVIEW_JOB_STATUS || 'unknown',
      target
    ),
    ...collectPreviewTrack(
      controls,
      'controls',
      env.PROD_CERT_PREVIEW_CONTROLS_JOB_STATUS || 'unknown',
      target
    ),
  ];
}
