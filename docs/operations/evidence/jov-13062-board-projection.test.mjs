import assert from 'node:assert/strict';
import test from 'node:test';

/**
 * @typedef {{ id: string, status: string, updatedAt: string }} IssueSnapshot
 * @typedef {{ source: 'linear', issue: IssueSnapshot } |
 *   { source: 'board', type: 'claim', issue: IssueSnapshot }} PilotEvent
 */

/**
 * Offline model. The map stands in for a Board sink that upserts by Linear ID.
 * @param {Map<string, IssueSnapshot>} cards
 * @param {PilotEvent[]} events
 */
function projectBatch(cards, events) {
  for (const event of events) {
    if (event.source !== 'linear') continue;

    const { id, status, updatedAt } = event.issue;
    const current = cards.get(id);
    // Linear snapshots in this fixture use canonical UTC ISO timestamps.
    if (current && current.updatedAt >= updatedAt) continue;
    cards.set(id, { id, status, updatedAt });
  }
}

test('a late update and its replay leave one card at the latest Linear status', () => {
  const id = 'synthetic-linear-issue';
  const create = {
    source: /** @type {const} */ ('linear'),
    issue: { id, status: 'Todo', updatedAt: '2026-11-19T18:00:00.000Z' },
  };
  const delayed = {
    source: /** @type {const} */ ('linear'),
    issue: { id, status: 'In Progress', updatedAt: '2026-11-19T18:01:00.000Z' },
  };
  const update = {
    source: /** @type {const} */ ('linear'),
    issue: { id, status: 'In Review', updatedAt: '2026-11-19T18:02:00.000Z' },
  };
  const close = {
    source: /** @type {const} */ ('linear'),
    issue: { id, status: 'Done', updatedAt: '2026-11-19T18:03:00.000Z' },
  };
  const cards = new Map();

  projectBatch(cards, [create]);
  assert.deepEqual([...cards.values()], [create.issue]);
  projectBatch(cards, [update]);
  assert.deepEqual([...cards.values()], [update.issue]);
  projectBatch(cards, [close]);
  assert.deepEqual([...cards.values()], [close.issue]);

  projectBatch(cards, [delayed]);
  const closedCard = cards.get(id);
  assert.deepEqual([...cards.values()], [close.issue]);
  projectBatch(cards, [delayed, close]);
  assert.strictEqual(cards.get(id), closedCard);
  assert.deepEqual([...cards.keys()], [id]);
});

test('a Board claim has no projection effect or path to mutate Linear', () => {
  const issue = Object.freeze({
    id: 'synthetic-linear-issue',
    status: 'Todo',
    updatedAt: '2026-11-19T18:00:00.000Z',
  });
  const cards = new Map();
  projectBatch(cards, [{ source: 'linear', issue }]);
  const originalCard = cards.get(issue.id);

  // A newer claim carrying a different state still has no authority.
  const effects = projectBatch(cards, [
    {
      source: 'board',
      type: 'claim',
      issue: {
        ...issue,
        status: 'In Progress',
        updatedAt: '2026-11-19T18:01:00.000Z',
      },
    },
  ]);

  assert.equal(effects, undefined);
  assert.strictEqual(cards.get(issue.id), originalCard);
  assert.deepEqual([...cards.values()], [issue]);
  assert.equal(issue.status, 'Todo');
});
