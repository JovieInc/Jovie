import { describe, expect, it, vi } from 'vitest';
import { needsTimDecisionComment, needsTimRevision } from './linear-needs-tim';
import { decideLinearNeedsTim } from './linear-needs-tim-decision.server';

vi.mock('./linear-coordination-live', () => ({ linearGraphql: vi.fn() }));

const revision = needsTimRevision({
  identifier: 'JOV-1',
  title: 'Pick the launch price',
});

function fakeLinear(labels: string[], comments: string[] = []) {
  return vi.fn(async (query: string, _variables?: Record<string, unknown>) => {
    if (query.startsWith('query')) {
      return {
        issue: {
          identifier: 'JOV-1',
          title: 'Pick the launch price',
          state: { type: 'started' },
          labels: { nodes: labels.map(name => ({ id: `id-${name}`, name })) },
          comments: { nodes: comments.map(body => ({ body })) },
        },
      };
    }
    if (query.includes('commentCreate')) {
      return { commentCreate: { success: true } };
    }
    return { issueRemoveLabel: { success: true } };
  });
}

const input = {
  id: 'issue-1',
  revision,
  decision: 'reject' as const,
  decidedBy: 'operator-1',
  note: 'Too early.',
};

describe('decideLinearNeedsTim', () => {
  it('comments the answer, then removes the needs-tim label', async () => {
    const graphql = fakeLinear(['needs-tim']);
    await expect(
      decideLinearNeedsTim(input, graphql as never)
    ).resolves.toEqual({ outcome: 'recorded', duplicate: false });
    expect(graphql).toHaveBeenCalledTimes(3);
    expect(graphql.mock.calls[1]![1]).toEqual({
      id: 'issue-1',
      body: needsTimDecisionComment(input),
    });
    expect(graphql.mock.calls[2]![1]).toEqual({
      id: 'issue-1',
      labelId: 'id-needs-tim',
    });
  });

  it('removes every needs-Tim label the issue carries', async () => {
    const graphql = fakeLinear(['needs-tim', 'bug', 'human-review-required']);
    await expect(
      decideLinearNeedsTim(input, graphql as never)
    ).resolves.toEqual({ outcome: 'recorded', duplicate: false });
    expect(graphql.mock.calls.slice(2).map(call => call[1])).toEqual([
      { id: 'issue-1', labelId: 'id-needs-tim' },
      { id: 'issue-1', labelId: 'id-human-review-required' },
    ]);
  });

  it('writes nothing when the same answer is already on the issue', async () => {
    const graphql = fakeLinear([], [needsTimDecisionComment(input)]);
    await expect(
      decideLinearNeedsTim(input, graphql as never)
    ).resolves.toEqual({ outcome: 'recorded', duplicate: true });
    expect(graphql).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when the ask was answered in Linear', async () => {
    const graphql = fakeLinear(['bug']);
    await expect(
      decideLinearNeedsTim(input, graphql as never)
    ).resolves.toEqual({ outcome: 'closed' });
    expect(graphql).toHaveBeenCalledTimes(1);
  });

  it('fails loudly when Linear refuses the label removal', async () => {
    const graphql = fakeLinear(['needs-tim']);
    graphql.mockImplementationOnce(async () => ({
      issue: {
        identifier: 'JOV-1',
        title: 'Pick the launch price',
        state: { type: 'started' },
        labels: { nodes: [{ id: 'id-needs-tim', name: 'needs-tim' }] },
        comments: { nodes: [{ body: needsTimDecisionComment(input) }] },
      },
    }));
    graphql.mockImplementationOnce(async () => ({
      issueRemoveLabel: { success: false },
    }));
    await expect(decideLinearNeedsTim(input, graphql as never)).rejects.toThrow(
      'Linear issueRemoveLabel failed'
    );
  });
});
