import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convergeEvidence, routeEvidence } from './idea-radar.mjs';
import { upstreamGitHubObservation as observe } from './upstream-source-observation.mjs';

const time = '2026-12-07T04:00:00.000Z';
const control = {
  repository: 'openclaw/openclaw',
  event: 'release.published',
  observedAt: time,
  item: {
    id: 11,
    tag_name: 'v1.2.3',
    name: 'Restart recovery',
    body: 'Original evidence.',
    published_at: '2026-12-07T00:00:00.000Z',
    draft: false,
    prerelease: false,
  },
};
test('stable public releases are evidence, not work', () => {
  const o = observe(control);
  assert.equal(o.evidenceQuality, 'stable-release-notes');
  assert.equal(
    o.provenance.sourceUrl,
    'https://github.com/openclaw/openclaw/releases/tag/v1.2.3'
  );
  assert.deepEqual(routeEvidence(o), {
    destination: 'canonical-evidence-lifecycle',
    createsLinearIssue: false,
  });
});
test('replay converges, edits keep original revisions', () => {
  const a = observe(control);
  const same = observe({ ...control, observedAt: '2026-12-07T04:01:00.000Z' });
  assert.equal(convergeEvidence(a, same).sourceRevisions.length, 1);
  const edited = observe({
    ...control,
    supersedes: a.sourceRevisions[0].id,
    item: { ...control.item, body: 'Edited evidence.' },
  });
  assert.equal(convergeEvidence(a, edited).sourceRevisions.length, 2);
  const unbound = observe({
    ...control,
    item: { ...control.item, body: 'Unbound edit.' },
  });
  assert.throws(
    () => convergeEvidence(a, unbound),
    /requires explicit supersedes/
  );
});
test('draft and unsupported repository cannot produce evidence', () => {
  assert.equal(
    observe({ ...control, item: { ...control.item, draft: true } }),
    null
  );
  assert.equal(observe({ ...control, repository: 'new/other' }), null);
  assert.equal(observe({ ...control, repository: 'vercel/eve' }), null);
});
test('prerelease remains distinct and a source supplied URL is ignored', () => {
  const o = observe({
    ...control,
    item: {
      ...control.item,
      prerelease: true,
      html_url: 'https://example.com/fake',
    },
  });
  assert.equal(o.evidenceQuality, 'prerelease-notes');
  assert.equal(
    o.provenance.sourceUrl,
    'https://github.com/openclaw/openclaw/releases/tag/v1.2.3'
  );
});
test('QM desktop tag churn is skipped; merged improvements are allowed', () => {
  assert.equal(
    observe({
      ...control,
      repository: 'yc-software/qm',
      item: { ...control.item, tag_name: 'desktop-v0.1.13' },
    }),
    null
  );
  const o = observe({
    ...control,
    repository: 'yc-software/qm',
    event: 'pull_request.merged',
    item: {
      id: 91,
      number: 41,
      merged: true,
      merged_at: time,
      merge_commit_sha: 'a'.repeat(40),
      title: 'Durable receipt',
    },
  });
  assert.equal(o.evidenceQuality, 'merged-upstream-change');
  assert.equal(
    o.provenance.sourceUrl,
    'https://github.com/yc-software/qm/pull/41'
  );
});
test('non-merged pull request and invalid record are rejected', () => {
  assert.equal(
    observe({
      ...control,
      repository: 'yc-software/qm',
      event: 'pull_request.merged',
    }),
    null
  );
  assert.equal(
    observe({ ...control, item: { ...control.item, id: null } }),
    null
  );
});

test('QM, Hermes and OpenClaw product releases retain distinct evidence on replay', () => {
  const evidence = [
    'yc-software/qm',
    'NousResearch/hermes-agent',
    'openclaw/openclaw',
  ].map(repository => {
    const input = { ...control, repository };
    const initial = observe(input);
    const replay = observe({
      ...input,
      observedAt: '2026-12-07T04:02:00.000Z',
    });
    const converged = convergeEvidence(initial, replay);
    assert.equal(converged.sourceRevisions.length, 1);
    assert.equal(
      converged.sourceRevisions[0].sourceTimestamp,
      control.item.published_at
    );
    assert.ok(converged.provenance.sourceUrl.includes(repository));
    return converged.id;
  });
  assert.equal(new Set(evidence).size, 3);
});

test('missing delivery time and non-product QM artifact are skipped', () => {
  assert.equal(observe({ ...control, observedAt: undefined }), null);
  assert.equal(
    observe({
      ...control,
      repository: 'yc-software/qm',
      item: { ...control.item, tag_name: 'pi-ai-v1.2.3' },
    }),
    null
  );
});
