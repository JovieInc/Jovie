import { createHash } from 'node:crypto';
import {
  JOVIE_TEAM_ID,
  linearGraphql,
} from '../../../scripts/lib/linear-issue-intake.mjs';

const { SOURCE_RUN, SOURCE_ATTEMPT, EXPECTED_ID, OBSERVED_ID } = process.env;
if (
  ![SOURCE_RUN, SOURCE_ATTEMPT].every(s => /^[1-9]\d*$/.test(s ?? '')) ||
  !/^dpl_[A-Za-z0-9]+$/.test(EXPECTED_ID ?? '') ||
  (OBSERVED_ID && !/^dpl_[A-Za-z0-9]+$/.test(OBSERVED_ID))
) {
  throw new Error('Invalid alias incident metadata');
}
const bytes = createHash('sha256')
  .update(
    `production-alias:${process.env.GITHUB_REPOSITORY}:${SOURCE_RUN}:${SOURCE_ATTEMPT}`
  )
  .digest();
bytes[6] = (bytes[6] & 15) | 128;
bytes[8] = (bytes[8] & 63) | 128;
const id = bytes
  .subarray(0, 16)
  .toString('hex')
  .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
const apiKey = process.env.LINEAR_API_KEY;
const result = await linearGraphql(
  {
    query:
      'mutation LeaseIncident($input:IssueCreateInput!){issueCreate(input:$input){success}}',
    variables: {
      input: {
        id,
        teamId: JOVIE_TEAM_ID,
        priority: 1,
        title: `external_alias_mutation: controller ${SOURCE_RUN}/${SOURCE_ATTEMPT}`,
        description: `Expected ${EXPECTED_ID}; canonical alias observed ${OBSERVED_ID || 'unassigned'}. Neither deployment is certified by this lease. Do not force-restore. Check Vercel activity for the writer principal/credential (the rotation incident used the Vercel CLI credential; actor identity cannot be inferred from alias state). Use the controller rebuild request/dispatch path after credential rotation, not CLI promotion.`,
      },
    },
    apiKey,
  },
  'alias_incident'
);
if (!result.data?.issueCreate?.success) {
  const existing = await linearGraphql(
    {
      query: 'query LeaseIncident($id:String!){issue(id:$id){id}}',
      variables: { id },
      apiKey,
    },
    'alias_incident_verify'
  );
  if (existing.data?.issue?.id !== id) {
    console.error('::warning::Could not confirm the alias incident in Linear.');
    if (process.env.PRODUCTION_ALIAS_LEASE_ENFORCE === 'true')
      process.exitCode = 1;
  }
}
