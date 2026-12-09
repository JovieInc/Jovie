import { linearRequest } from './linear-cooldown.mjs';

async function linearGraphql(
  { query, variables, apiKey, fetchImpl = fetch },
  caller
) {
  const result = await linearRequest({
    key: apiKey,
    query,
    variables,
    fetchImpl,
  });
  if (!result.ok) {
    return {
      ok: false,
      reason: result.reason ?? `${caller}_transport`,
      body: result.data ?? result.text,
    };
  }
  if (Array.isArray(result.data?.errors) && result.data.errors.length > 0) {
    return {
      ok: false,
      reason: `${caller}_graphql_error`,
      body: result.data.errors,
    };
  }
  return { ok: true, data: result.data?.data ?? null, raw: result.data };
}

const ISSUE_IDENT_RE = /^[A-Z]{2,5}-\d+$/;

async function resolveLinearIssueIdByIdentifier(
  identifier,
  { apiKey, fetchImpl }
) {
  const match = String(identifier ?? '').trim();
  if (!ISSUE_IDENT_RE.test(match)) {
    return { ok: false, reason: 'invalid_issue_identifier' };
  }
  const [team, number] = match.split('-');
  const found = await linearGraphql(
    {
      query: `query($filter: IssueFilter!) {
        issues(first: 1, filter: $filter) { nodes { id identifier } }
      }`,
      variables: {
        filter: { team: { key: { eq: team } }, number: { eq: Number(number) } },
      },
      apiKey,
      fetchImpl,
    },
    'linear_issue_ident_lookup'
  );
  if (!found.ok) return found;
  const node = found.data?.issues?.nodes?.[0];
  return node?.id
    ? { ok: true, id: node.id }
    : { ok: false, reason: 'issue_not_found', identifier: match };
}

export async function ensureIssueBlockedByRelations({
  issueId,
  blockedByIdentifiers = [],
  apiKey = process.env.LINEAR_API_KEY,
  fetchImpl = fetch,
}) {
  if (!apiKey) return { ok: false, reason: 'missing_linear_api_key' };
  if (!issueId) return { ok: false, reason: 'missing_issue_id' };
  const wanted = [
    ...new Set(
      (blockedByIdentifiers ?? [])
        .map(value => String(value).trim())
        .filter(value => ISSUE_IDENT_RE.test(value))
    ),
  ];
  const linked = [];
  for (const identifier of wanted) {
    const resolved = await resolveLinearIssueIdByIdentifier(identifier, {
      apiKey,
      fetchImpl,
    });
    if (!resolved.ok) return resolved;
    if (resolved.id === issueId) continue;
    const created = await linearGraphql(
      {
        query: `mutation($issueId: String!, $relatedIssueId: String!, $type: IssueRelationType!) {
          relationCreate(input: { issueId: $issueId, relatedIssueId: $relatedIssueId, type: $type }) {
            success
          }
        }`,
        variables: {
          issueId,
          relatedIssueId: resolved.id,
          type: 'blocked_by',
        },
        apiKey,
        fetchImpl,
      },
      'linear_relation_create'
    );
    if (!created.ok) return created;
    if (!created.data?.relationCreate?.success) {
      return {
        ok: false,
        reason: 'linear_relation_create_unsuccessful',
        identifier,
      };
    }
    linked.push(identifier);
  }
  return { ok: true, linked };
}
