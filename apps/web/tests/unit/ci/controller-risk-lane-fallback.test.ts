import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Older queue-proven main attempts only published their merge-group risk
// artifact. Keep the trusted fallback while new main runs publish directly.
const workflow = readFileSync(
  resolve(
    __dirname,
    '../../../../../.github/workflows/production-controller.yml'
  ),
  'utf8'
);
const step = workflow.slice(
  workflow.indexOf('- name: Resolve exact CI risk lane'),
  workflow.indexOf('- name: Require fresh exact-main deployment authority')
);

describe('production controller risk lane (JOV-5939 follow-up)', () => {
  it('prefers the triggering run and falls back to the exact-SHA merge-group CI run', () => {
    expect(step).toContain(
      'gh run download "$SOURCE_RUN_ID" --name "$artifact"'
    );
    expect(step).toContain(
      'head_sha=$SOURCE_SHA&event=merge_group&status=success'
    );
    expect(step).toContain(
      'select(.path == ".github/workflows/ci.yml" and .head_sha =='
    );
    expect(step).toContain(
      '.event == "merge_group" and .status == "completed" and .conclusion == "success")'
    );
    expect(step).toContain('ci-risk-classification-');
    expect(step).toContain(
      'SOURCE_SHA: ${{ fromJSON(needs.release-source.outputs.ci).head_sha }}'
    );
    const source = readFileSync(
      resolve(
        __dirname,
        '../../../../../.github/scripts/staging-release-source.mjs'
      ),
      'utf8'
    );
    expect(source).toContain("exactRun(ci, repository, CI_PATH, 'push')");
    expect(source).toContain('ci.head_sha === completion.sha');
  });

  it('still fails closed to unknown when no exact classification exists', () => {
    expect(step).toContain('risk_lane=unknown');
    expect(step).toMatch(
      /\^\(low\|medium\|high\)\$ \]\] \|\| risk_lane=unknown/
    );
  });

  it('requires a risk receipt from current main even when the queue proves the build', () => {
    const ci = readFileSync(
      resolve(__dirname, '../../../../../.github/workflows/ci.yml'),
      'utf8'
    );
    const classifier = ci.slice(
      ci.indexOf('\n  ci-risk-classifier:'),
      ci.indexOf('\n  ci-env-example-guard:')
    );
    const readiness = ci.slice(ci.indexOf('\n  main-release-ready:'));
    const queueReady = readiness.split(
      'if [ "$QUEUE_PROVEN" = "true" ]; then'
    )[1];
    const queueEvidence = queueReady.split(
      'echo "evidence_mode=merge_group"'
    )[0];

    expect(classifier).toContain(
      "needs.main-queue-provenance.outputs.is_current == 'true'"
    );
    expect(classifier).not.toContain(
      'needs.main-queue-provenance.outputs.queue_proven'
    );
    expect(classifier).toContain(
      "continue-on-error: ${{ github.event_name != 'push' }}"
    );
    expect(classifier).toContain('if-no-files-found: error');
    expect(queueEvidence).toContain('if [ "$RISK_RESULT" != "success" ]; then');
    expect(queueEvidence).not.toContain('"CI Risk Classifier:$RISK_RESULT"');
    expect(queueEvidence).toContain('"Unit Tests:$UNIT_RESULT"');
    expect(queueEvidence).toContain('"Build + Layout:$BUILD_LAYOUT_RESULT"');
  });
});
