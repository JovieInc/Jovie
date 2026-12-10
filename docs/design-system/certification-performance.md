# Component certification performance

The certificate keeps every criterion and evidence binding. It parses a component
once for ownership, token and frontend checks, removes the unused state-analysis
parse, and discovers overlapping recursive roots once. The `packages/ui`
top-level scope and canonical certificate order are preserved.

Against baseline `f49eba8f9d`, a frozen snapshot contained 1,371 components and 11
criteria. Five alternating subprocess measurements after one warmup each reduced
median whole-tree reporting from **4,614.61 ms to 3,019.66 ms**: **34.56% less time**
and **1.53× throughput**. Every full report matched, excluding `generatedAt`.

These are local shared-cloud timings, with other agents and dependency setup
active; they are not hosted-CI, browser, mutation-runner or model-latency evidence.
The snapshot freezes source, tests, stories, policy and recorded benchmark inputs
so parallel edits cannot masquerade as a speedup or semantic change.

**Ship now:** reuse syntax trees and inventory walks. **Re-evaluate when:** rendered
capture, mutation or model calls dominate measured end-to-end certification.
**Then:** optimize that stage using its receipts, retaining fail-closed checks.

## Story Evidence: recovering completed work

An incomplete main capture matrix cannot publish certificate evidence. When
the existing main failure reporter runs, it can save already-uploaded,
same-attempt shard pairs to the separate `story-evidence-retry-v1-` cache.
It starts no additional job. A subsequent planner reuses only paired passes
with both themes, the full current story set, the exact source hash, and the
current render-closure binding. Matching canonical pairs take precedence.
Failures, missing uploads, and stale pairs still get captured. A failed-jobs
rerun that reuses the original plan does not see the new checkpoint.

The certificate only restores `component-story-evidence-` from a successful
canonical producer. A retry checkpoint is not a certificate, and a cold plan
with no matching receipts still does the same work. Compare runner-minutes
including the failure reporter, plan renders, cancelled shards, and exact
canonical publication on comparable runs before counting this as savings.

Within the existing 20-shard cap, the planner balances whole components by
the most recent measured duration of each story × theme. Unmeasured renders
use the historical calibration from surviving cold jobs, not a measured
per-story cost. The 20-minute estimate guides sizing; it is not a completion
promise. At 23 minutes from the shard's first step, the browser closes so a
slow shard can upload complete component pairs before the 25-minute job
limit. The shard then fails, keeping incomplete evidence out of canonical
publication. A hard runner kill before upload is still unrecoverable.

The 10-matrix historical cohort initially had no reusable receipts. A
counterfactual replay using qualifying archived pairs reduced selection from
163,832 to 123,886 renders, without counting any new partial uploads. Three
boundary changes were root scripts unrelated to rendering; the web/UI
TypeScript configuration and Storybook catalog still invalidate shared
bindings. Without prior evidence the cold shard p95 estimate remains
24:12–24:28. A same-proof cold speedup and hosted allocation measurements
are still required; fewer timeout cancellations alone do not show a win.

### Shared static preview

For plans of five or more shards, the existing planner can build Storybook
once and share a static archive within the same run. It publishes the archive
only if its complete Storybook index matches the plan and the build and
archive fit the planner budgets. Smaller plans, bundle mismatches and
bounded-build misses keep the dev preview. The static server binds loopback,
and each render still gets a fresh browser context, the same viewport,
requested theme, screenshot, console checks and WCAG 2.2 AA axe scan.

A local profile of eight real stories (16 light/dark renders) compared dev
and static previews with the same subset and docgen disabled for both.
The complete outcomes and screenshot hashes matched in all 16 pairs.
Mean time was **3,250 → 1,195 ms** per render, mainly navigation
**1,483 → 243 ms** and Storybook readiness **1,100 → 260 ms**.
Axe was **552 → 576 ms** and fresh context setup remained **5 ms**.
The subset build took 17.83 s and packed to about 19 MB. These are local
subset numbers, not a full-catalog or hosted forecast. Capture uses the
canonical Storybook configuration, not the subset's docgen override. Check
complete cold publication, proof parity, archive handling and total allocated
time on existing hosted runs before claiming fleet savings.

Run from the repo root with its pinned Node and installed dependencies. The
following creates temporary baseline modules and frozen input files, checks full
report parity, and prints raw timings and medians. It adds no timing assertion to CI.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const repo = process.cwd();
const temp = mkdtempSync(join(tmpdir(), 'component-cert-benchmark-'));
const snapshot = join(temp, 'snapshot');
const revision = 'f49eba8f9d';
for (const path of ['packages/ui', 'apps/web/components', 'docs/design-system']) {
  mkdirSync(dirname(join(snapshot, path)), { recursive: true });
  cpSync(join(repo, path), join(snapshot, path), { recursive: true });
}
const baselineLib = join(temp, 'baseline-lib.mjs');
const baselineCli = join(temp, 'baseline-cli.mjs');
for (const [path, output] of [
  ['scripts/lib/component-certificate.mjs', baselineLib],
  ['scripts/component-certificate.mjs', baselineCli],
]) {
  const source = execFileSync('git', ['show', `${revision}:${path}`], { encoding: 'utf8' });
  const base = pathToFileURL(join(repo, path));
  writeFileSync(output, source.replace(/from '([^']+)'/g, (all, spec) => {
    if (spec === 'typescript') return `from '${import.meta.resolve('typescript')}'`;
    if (!spec.startsWith('.')) return all;
    const url = output === baselineCli && spec === './lib/component-certificate.mjs'
      ? pathToFileURL(baselineLib) : new URL(spec, base);
    return `from '${url.href}'`;
  }));
}
const samples = { before: [], after: [] };
let reference;
for (let iteration = 0; iteration < 6; iteration++) {
  for (const [variant, cli] of [
    ['before', baselineCli], ['after', join(repo, 'scripts/component-certificate.mjs')],
  ]) {
    const output = join(temp, `${variant}.json`);
    const start = performance.now();
    execFileSync(process.execPath, [cli, '--repo-root', snapshot, '--all', '--out', output]);
    const elapsed = performance.now() - start;
    const { generatedAt, ...report } = JSON.parse(readFileSync(output, 'utf8'));
    reference ??= report;
    assert.deepEqual(report, reference);
    if (iteration > 0) samples[variant].push(elapsed);
  }
}
const median = xs => [...xs].sort((a, b) => a - b)[2];
console.log(JSON.stringify({ revision, components: reference.totals.components,
  identicalReports: true, samples,
  medianMs: Object.fromEntries(Object.entries(samples).map(([key, xs]) => [key, median(xs)])),
}, null, 2));
console.log(`Temporary evidence: ${temp}`);
JS
```

## Story evidence: keeping it fast

Story evidence (the `visual` and `a11y` criteria) used to bind every receipt to
one digest over all render inputs, so any merge to main staled every receipt
and the next run recaptured everything. Receipts now bind to each component's
own render closure (`jovie.component-render-inputs/v2`,
`scripts/lib/component-render-closure.mjs`): the component file, its story
files, everything they import, Storybook alias mocks, and a small shared set
(the Storybook preview and its imports, global CSS, configs, package manifests
and the lockfile). An import the graph cannot resolve, or a dynamic import,
falls back to the old global digest for that component only, so it fails
closed.

`visual-a11y.yml` runs it in three steps. **Plan** restores the last evidence,
builds a static story index, keeps every receipt whose source and closure are
unchanged, and sizes up to 20 capture shards for the rest at about 400 renders
each. **Capture** runs those shards in parallel. **Merge** joins the shards
with the reused receipts, saves the cache the certificate restores, and
reports the run against its budget: a cold run within 15 minutes, an
incremental one within 6. Over budget warns; it never fails.

Measured on main at `5bf11983` (Nov 14): 1,376 components, 1,279 with stories,
9,472 renders. Binding takes about 1.5 s and planning 3 s. Over the last 60
main commits, 27 touched render inputs: v1 recaptured all 1,376 components on
each, v2 about 205 on average. Keep it that way:

- Keep the shared set small. Files the preview imports reach every receipt, so
  import from a module's own file (`@jovie/ui/atoms/button`), never a barrel,
  in anything `.storybook/preview.tsx` reaches.
- Ship certification fixes as batch PRs by area (one PR for dozens of
  components), never one PR per component. Each merge then costs one
  incremental run, not one per component.
- Watch the plan line in the run summary. If `reused` stays low after a quiet
  merge, a file has crept into the shared set. `stats.shared` from
  `componentRenderBindings` gives its size (89 files at `5bf11983`: 81 traced
  plus the 8 capture-code files), and
  `buildRenderGraph(root).closure(['apps/web/.storybook/preview.tsx']).files`
  lists what the preview reaches.
- A change to the capture code (`PRODUCER_INPUTS`: the producer scripts and
  `visual-a11y.yml`) re-proves every receipt, so expect one cold run after it.
- Axe findings and wrong-theme renders are reused as failures until the
  component's closure changes. Any other failure (no capture, no render, an
  error, no screenshot) is marked `retry` and captured again on the next run,
  so one flaky run never parks a component.
