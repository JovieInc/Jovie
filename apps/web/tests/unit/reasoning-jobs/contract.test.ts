import {
  buildResultRecord,
  hostActivityToken,
  isExpired,
  isHostActivityToken,
  parseReasoningJob,
  REASONING_RESULT_MARKER,
  reasoningJobToken,
  reconcile,
  renderResultComment,
  topIds,
} from '@jovie/agent-transport-contracts/reasoning-job';
import { describe, expect, it } from 'vitest';

const ISSUE_ID = '4f0c6c1e-9b0a-4d8e-a1a1-1b2c3d4e5f60';

function issue(description: string) {
  return {
    id: ISSUE_ID,
    identifier: 'JOV-900',
    title: 'Rank the bets',
    description,
  };
}

function block(job: Record<string, unknown>) {
  return `Summer filed this.\n\n\`\`\`json\n${JSON.stringify(job)}\n\`\`\``;
}

describe('reasoning job contract', () => {
  it('keys a run by issue and each host activity by run, kind and attempt', () => {
    expect(reasoningJobToken(ISSUE_ID)).toBe(`reasoning:${ISSUE_ID}`);
    const token = hostActivityToken(ISSUE_ID, 'propose', 'wrun_01ABC', 2);
    expect(token).toBe(`reasoning:${ISSUE_ID}:wrun_01ABC:propose:2`);
    expect(isHostActivityToken(token)).toBe(true);
    expect(isHostActivityToken(`reasoning:${ISSUE_ID}`)).toBe(false);
    expect(isHostActivityToken(`reasoning:${ISSUE_ID}:wrun:deploy:1`)).toBe(
      false
    );
  });

  it('parses only a summer.reasoning-job/v1 block and bounds its fields', () => {
    expect(parseReasoningJob(issue('no block here'))).toBeNull();
    expect(
      parseReasoningJob(issue(block({ schema: 'other/v1', question: 'x' })))
    ).toBeNull();

    const job = parseReasoningJob(
      issue(
        block({
          schema: 'summer.reasoning-job/v1',
          question: ' Which bet first? ',
          decisionType: 'not-a-type',
          contextRefs: Array.from({ length: 30 }, (_, i) => `JOV-${i + 1}`),
          topN: 42,
          deadline: '2026-12-19T00:00:00Z',
          escalation: { schema: 'summer.judgment-escalation/v0' },
        })
      )
    );
    expect(job).toMatchObject({
      issueId: ISSUE_ID,
      identifier: 'JOV-900',
      question: 'Which bet first?',
      decisionType: 'ranking',
      topN: null,
      escalation: null,
    });
    expect(job?.contextRefs).toHaveLength(25);
    expect(job && isExpired(job, Date.parse('2026-12-18T00:00:00Z'))).toBe(
      false
    );
    expect(job && isExpired(job, Date.parse('2026-12-20T00:00:00Z'))).toBe(
      true
    );
  });

  it('normalizes ranking ids the way the Python lane does', () => {
    expect(
      topIds([{ id: 'jov-12 ship it' }, { id: 'Option B' }, 'c', 'd'])
    ).toEqual(['JOV-12', 'option b', 'c']);
  });

  it('reconciles deterministically', () => {
    const proposal = {
      confidence: 0.8,
      ranking: [{ id: 'JOV-1' }, { id: 'JOV-2' }, { id: 'JOV-3' }],
    };
    expect(reconcile(null, null).confidence).toBe('failed');
    expect(reconcile(proposal, null)).toEqual({
      confidence: 'low',
      agreement: 0,
      reasons: ['adversarial review unavailable'],
    });
    expect(
      reconcile(proposal, {
        verdict: 'agree',
        counterRanking: ['JOV-1', 'JOV-3', 'JOV-9'],
      })
    ).toEqual({
      confidence: 'high',
      agreement: 0.67,
      reasons: ['reviewer kept the #1 and the top three'],
    });
    const disagreement = reconcile(
      { ...proposal, confidence: 0.4 },
      { verdict: 'reject', counterRanking: ['JOV-9'] }
    );
    expect(disagreement.confidence).toBe('low');
    expect(disagreement.reasons).toEqual([
      'reviewer rejected the #1 option',
      'top pick differs (JOV-1 vs JOV-9)',
      'top-3 overlap 0',
      'proposer confidence 0.4 below 0.6',
    ]);
  });

  it('renders the result block Summer consumes', () => {
    const job = parseReasoningJob(
      issue(
        block({
          schema: 'summer.reasoning-job/v1',
          question: 'Q',
          contextRefs: ['JOV-1', 'https://x.test'],
        })
      )
    );
    if (!job) throw new Error('job expected');
    const proposal = {
      summary: 'Do JOV-1',
      confidence: 0.9,
      ranking: [{ id: 'JOV-1', option: 'Ship', rationale: 'cheap' }],
    };
    const review = {
      verdict: 'agree' as const,
      counterRanking: ['JOV-1'],
      attacks: ['none'],
    };
    const record = buildResultRecord({
      job,
      verdict: reconcile(proposal, review),
      proposal: { model: 'z-ai/glm-5.3', output: proposal },
      review: { model: 'grok-4.7', output: review },
      research: null,
      priorArt: null,
      gbrainSlug: 'ops/summer/decisions/x',
      runId: 'wrun_1',
      completedAt: '2026-12-18T00:00:00.000Z',
    });
    expect(record).toMatchObject({
      schema: 'summer.reasoning-result/v1',
      job: 'JOV-900',
      confidence: 'high',
      proposer: 'z-ai/glm-5.3',
      reviewer: 'grok-4.7',
      ranking: [{ id: 'JOV-1', option: 'Ship' }],
      runtime: { kind: 'vercel-workflow', runId: 'wrun_1' },
      decisionEvidence: { internalEvidence: ['JOV-1'] },
    });
    const comment = renderResultComment(record, proposal, review, null);
    const json = comment
      .split(`${REASONING_RESULT_MARKER}\n\`\`\`json\n`)[1]
      ?.replace(/\n\`\`\`$/, '');
    expect(JSON.parse(json ?? '')).toEqual(record);
    expect(comment).toContain('1. `JOV-1` Ship: cheap');
  });
});
