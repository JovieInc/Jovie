import {
  linearGraphql,
  upsertLinearIssueByTitleFingerprint,
} from './linear-issue-intake.mjs';
import { withLinearRetry } from './linear-retry.mjs';

export async function upsertExceptionRenewal(
  { fingerprint, exception },
  { apiKey = process.env.LINEAR_API_KEY, fetchImpl = fetch } = {}
) {
  const owner = exception.owner?.trim();
  if (!owner) return { ok: false, reason: 'linear_renewal_owner_missing' };
  const isUserId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(owner);
  const lookup = isUserId
    ? {
        query:
          'query RenewalOwner($owner: String!) { user(id: $owner) { id active } }',
      }
    : {
        query: `query RenewalOwner($owner: String!) {
          users(first: 2, filter: {
            active: { eq: true }
            or: [
              { name: { eqIgnoreCase: $owner } }
              { displayName: { eqIgnoreCase: $owner } }
              { email: { eqIgnoreCase: $owner } }
            ]
          }) { nodes { id active } }
        }`,
      };
  const result = await linearGraphql(
    { ...lookup, variables: { owner }, apiKey, fetchImpl },
    'linear_renewal_owner'
  );
  if (!result.ok) return result;
  const owners = isUserId
    ? [result.data?.user]
    : (result.data?.users?.nodes ?? []);
  if (owners.length !== 1 || !owners[0]?.active || !owners[0].id) {
    return { ok: false, reason: 'linear_renewal_owner_unresolved' };
  }

  return upsertLinearIssueByTitleFingerprint({
    fingerprint,
    title:
      `[${fingerprint}] Decide exception renewal for ${exception.package} (${exception.ghsa})`.slice(
        0,
        200
      ),
    description: [
      `The advisory exception for ${exception.package} (${exception.ghsa}) expires at ${exception.expires}.`,
      '',
      `Reachability proof: ${exception.reason}`,
      '',
      '## Done when',
      '- Renew the entry with updated reachability proof and an expiry at most 30 days out, or remove it once the alert is fixed.',
      '- Make the decision in `scripts/security/advisory-exceptions.json` before expiry.',
    ].join('\n'),
    assigneeId: owners[0].id,
    priority: 2,
    reopenTerminal: true,
    createStateName: 'Todo',
    apiKey,
    fetchImpl,
  });
}

export async function syncExceptionRenewals(renewals, actions) {
  for (const renewal of renewals) {
    const { fingerprint } = renewal;
    const op = 'renewal_upsert';
    const r = await withLinearRetry(() => upsertExceptionRenewal(renewal), {
      fingerprint,
      op,
    });
    actions.push({
      fingerprint,
      op,
      ok: r.ok,
      action: r.action,
      id: r.identifier,
      ...(!r.ok ? { reason: r.reason } : {}),
    });
  }
}
