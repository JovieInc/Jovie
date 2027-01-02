import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateCrossFamilyLaneAdmissionWithEvidence } from '../cross-family-lane-admission.mjs';

const reviewer = 'capy-ai[bot]';

for (const [
  number,
  headSha,
  headRefName,
  session,
  submitted_at,
  advisoryAt,
  body,
] of [
  [
    '30384',
    '63c00ad959efc4ca765b9d53ae8ad4cd067d9ecf',
    'fix/jov-18116-standalone-music-dock',
    'JOVI-1093',
    '2027-01-02T11:13:30Z',
    '2027-01-02T09:51:37Z',
    'Capy found no issues.',
  ],
  [
    '30212',
    '1758fd06cc61a868ff4306bf5f996d2a9a94c2ae',
    'capy/jovi-851-jov-17957-flicker-replay',
    'JOVI-851',
    '2027-01-02T06:03:10Z',
    '2027-01-02T11:26:00Z',
    'Capy found no issues. It also left 1 note, which you can read in Capy.',
  ],
]) {
  test(`head of #${number} admits with an unnamed review and Capy advisory`, async () => {
    const reads = [];
    const verdict = await evaluateCrossFamilyLaneAdmissionWithEvidence(
      {
        reviewThreads: [],
        headSha,
        pr: {
          authorLogin: 'itstimwhite',
          headRefName,
          body: `Builder-model: openai/gpt-6.3-astra\nBuilder-family: openai\nBuilder-session: ${session}`,
        },
        reviews: [
          {
            state: 'COMMENTED',
            user: { login: reviewer },
            commit_id: headSha,
            submitted_at,
            body,
          },
        ],
        comments: [
          {
            authorLogin: reviewer,
            createdAt: advisoryAt,
            body: 'Advisory review by anthropic/claude-opus-5-6, a Capy agent',
          },
        ],
      },
      `repos/jovieinc/jovie/pulls/${number}`,
      path => {
        reads.push(path);
        return [];
      }
    );
    assert.equal(verdict.allowed, true);
    assert.equal(verdict.reason, 'cross-family-capy-native-review');
    assert.deepEqual(reads, []);
  });
}
