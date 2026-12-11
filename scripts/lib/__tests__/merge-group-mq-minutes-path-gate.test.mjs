import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
const CI_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/ci.yml'),
  'utf8'
);

function jobBlock(jobId) {
  const marker = `  ${jobId}:`;
  const start = CI_WORKFLOW.indexOf(marker);
  if (start < 0) return '';
  const next = CI_WORKFLOW.indexOf('\n  ci-', start + marker.length);
  const end = CI_WORKFLOW.indexOf(
    '\n  main-release-ready:',
    start + marker.length
  );
  const stop = [next, end].filter(i => i > start).sort((a, b) => a - b)[0];
  return CI_WORKFLOW.slice(start, stop > start ? stop : undefined);
}

describe('merge-group MQ minutes path gates (JOV-17165)', () => {
  it('schedules Storybook Surface Matrix on UI paths only in merge_group', () => {
    const storybook = jobBlock('ci-storybook-surfaces');
    expect(storybook).toContain("github.event_name == 'merge_group'");
    expect(storybook).toContain(
      "needs.ci-path-changes.outputs.run_storybook_a11y == 'true'"
    );
    const mergeGroupSchedule = storybook.match(
      /github\.event_name == 'merge_group'[\s\S]*?blog_content_only != 'true'\s*\)/
    )?.[0];
    expect(mergeGroupSchedule).toBeTruthy();
    expect(mergeGroupSchedule).not.toContain("run_web == 'true'");
    expect(storybook).toContain(
      "github.event_name == 'push' &&\n          github.ref == 'refs/heads/main' &&\n          needs.ci-path-changes.outputs.run_web == 'true'"
    );
  });

  it('schedules visual compare on merge_group only when visual paths are selected', () => {
    const visual = jobBlock('ci-visual-snapshot-compare');
    expect(visual).toContain("github.event_name == 'merge_group'");
    expect(visual).toContain(
      'needs.ci-path-changes.outputs.run_homepage_visual =='
    );
    expect(visual).toContain('needs.ci-path-changes.outputs.run_marketing_dom');
    expect(visual).not.toMatch(
      /github\.event_name == 'merge_group' &&\s+needs\.ci-merge-group-workspace\.result == 'success'\s*\)/
    );
  });

  it('requires merge-group PR Ready to path-gate the shared visual build', () => {
    const ready = jobBlock('ci-merge-group-ready');
    expect(ready).toContain('RUN_MERGE_GROUP_VISUAL');
    expect(ready).toContain(
      '"Visual Snapshot Compare (build):$RUN_MERGE_GROUP_VISUAL:$VISUAL_COMPARE_RESULT"'
    );
    expect(ready).not.toMatch(
      /for gate in[\s\S]*"Visual Snapshot Compare:\$VISUAL_COMPARE_RESULT"/
    );
  });

  it('decouples cross-product Storybook proof from generic run_web', () => {
    const cross = jobBlock('ci-cross-product-integration');
    expect(cross).toContain(
      'RUN_STORYBOOK: ${{ needs.ci-path-changes.outputs.run_storybook_a11y }}'
    );
    expect(cross).toContain('[ "$RUN_STORYBOOK" != \'true\' ] ||');
  });
});
