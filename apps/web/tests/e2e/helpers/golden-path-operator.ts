import { registerHooks } from 'node:module';

// Only the isolated journey parent sends the ID, after matching the exact
// pending claim, artist, non-admin owner and private profile in its database.
process.once('message', async (profileId: unknown) => {
  if (
    typeof profileId !== 'string' ||
    process.env.VERCEL_ENV === 'production' ||
    !(
      process.env.E2E_TEST_MODE === '1' ||
      process.env.GOLDEN_PATH_PREVIEW_CERTIFICATION === '1'
    )
  )
    throw new Error('Expected an isolated Golden Path approval');

  // Resolve the server-only marker as in Next, without changing the React
  // runtime for the rest of the worker's dependencies.
  registerHooks({
    resolve(specifier, context, next) {
      return specifier === 'server-only'
        ? next(specifier, {
            ...context,
            conditions: [...context.conditions, 'react-server'],
          })
        : next(specifier, context);
    },
  });
  const { decideClaimVerification } = await import(
    '@/lib/claim/claim-verification-review.server'
  );
  const decision = await decideClaimVerification({
    profileId,
    decision: 'approve',
    decidedBy: null,
    reason: 'Golden Path approval fixture',
    fromCard: true,
  });
  // The decision and catalog import have finished. Close even when a DB
  // pool or telemetry interval would otherwise keep this worker alive.
  process.exit(decision.outcome === 'decided' ? 0 : 1);
});
