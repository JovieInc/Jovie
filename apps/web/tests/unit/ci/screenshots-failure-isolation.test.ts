import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// JOV-17952: one red /unfazed state in "Certify route DOM invariants" skipped
// every later producer, so all 21 screens lost their proof and the catalog
// never refreshed from Dec 5. Each producer runs on its own inputs, a failed
// catalog scenario keeps its last image, and the rest publish.

const ROOT = resolve(__dirname, '../../../../..');
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8');

type Step = {
  name?: string;
  id?: string;
  if?: string;
  run?: string;
  'timeout-minutes'?: number;
};
type Job = {
  needs?: string | string[];
  if?: string;
  'timeout-minutes'?: number;
  steps: Step[];
  outputs?: Record<string, string>;
};
const workflow = parseYaml(read('.github/workflows/screenshots.yml')) as {
  jobs: Record<string, Job>;
};
const generate = workflow.jobs.generate;
const ids = new Set(generate.steps.map(step => step.id).filter(Boolean));

const producers = generate.steps.filter(step =>
  /^(Capture |Certify route DOM|Verify public screenshot exports)/.test(
    step.name ?? ''
  )
);
const dependents = generate.steps.filter(
  step =>
    /^Bind /.test(step.name ?? '') ||
    /^Upload .*screen proof$/.test(step.name ?? '')
);

describe('Product Screenshots failure isolation', () => {
  it('runs every producer after the clean source tree, whatever failed before it', () => {
    expect(producers.length).toBeGreaterThan(10);
    for (const step of producers) {
      expect(step.if, step.name).toBe(
        "${{ !cancelled() && steps.source-ready.outcome == 'success' }}"
      );
    }
  });

  it('gates each proof bind and upload on its own producer only', () => {
    expect(dependents.length).toBeGreaterThan(20);
    for (const step of dependents) {
      const match = step.if?.match(
        /^\$\{\{ !cancelled\(\) && steps\.([a-z0-9-]+)\.outcome == 'success' \}\}$/
      );
      expect(match, step.name).not.toBeNull();
      expect(ids.has(match?.[1]), step.name).toBe(true);
      expect(match?.[1], step.name).not.toBe('source-ready');
    }
  });

  it('publishes an integrity-checked catalog even when another producer failed', () => {
    expect(generate.outputs?.['catalog-changed']).toBe(
      "${{ steps.catalog-upload.outcome == 'success' }}"
    );
    expect(workflow.jobs.publish.if).not.toContain('needs.generate.result');
    const integrity = generate.steps.find(
      step => step.id === 'catalog-integrity'
    );
    expect(integrity?.if).toContain('!cancelled()');
  });

  it('publishes the catalog when the stale product-shot repair fails', () => {
    const steps = workflow.jobs.publish.steps;
    const keep = steps.find(
      step => step.name === 'Keep committed product shots after a failed repair'
    );
    expect(keep?.if).toBe(
      "${{ !cancelled() && steps.product-shot-repair.outcome == 'failure' }}"
    );
    const repair = steps.find(step => step.id === 'product-shot-repair');
    expect(repair?.['timeout-minutes']).toBeLessThan(
      workflow.jobs.publish['timeout-minutes'] ?? 0
    );
    expect(repair?.run).toMatch(
      /shots:render --stale[\s\S]*node \.\.\/\.\.\/scripts\/invariants\/art-direction\/product-shots\.mjs/
    );
    for (const name of [
      'Download generated screenshot catalog',
      'Verify downloaded screenshot catalog',
      'Generate Jovie Bot token',
      'Create or update screenshot PR',
    ]) {
      const step = steps.find(candidate => candidate.name === name);
      expect(step?.if, name).toContain('!cancelled()');
      expect(step?.if, name).toContain(
        'needs.generate.outputs.catalog-changed'
      );
    }
    const publish = steps.find(
      step => step.name === 'Create or update screenshot PR'
    );
    expect(publish?.if).toContain("steps.catalog-verify.outcome != 'failure'");
  });

  it('publishes after certification, whatever it concluded', () => {
    // A publish job waiting for a runner beside certify marks the whole run
    // queued, and certification only trusts a run that is in progress.
    const { publish, certify } = workflow.jobs;
    expect(publish.needs).toEqual([
      'generate',
      'product-shots-freshness',
      'certify',
    ]);
    expect(publish.if).toContain('!cancelled()');
    expect(publish.if).not.toContain('needs.certify');
    expect(certify.needs).toBe('generate');
  });

  it('keeps one failed catalog scenario from skipping the rest', () => {
    const spec = read('apps/web/tests/product-screenshots/catalog.spec.ts');
    expect(spec).not.toContain("mode: 'serial'");
  });
});
