import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load as loadYaml } from 'js-yaml';
import { afterEach, expect, it, vi } from 'vitest';

/**
 * Run the workflow's inline router in this process. It walks the web import
 * graph, so a child process with its own deadline fails on a loaded runner
 * (JOV-17807). A throw or a non-zero exit still rejects.
 */
async function runRouteScript(script, dir, env) {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const file = join(dir, 'route.mjs');
  await writeFile(
    file,
    script.replaceAll(
      "'./.github/",
      `'${pathToFileURL(process.cwd())}/.github/`
    )
  );
  await import(pathToFileURL(file).href);
}

afterEach(() => vi.unstubAllEnvs());

it.each(["throw new Error('router failed')", 'process.exit(1)'])(
  'fails when the router fails: %s',
  async script => {
    const dir = await mkdtemp(join(tmpdir(), 'failed-route-'));
    try {
      await expect(runRouteScript(script, dir, {})).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
);

it('admits Mac-only PRs, routes before Chromium, and preserves unavailable evidence without browser work', async () => {
  const workflow = /** @type {any} */ (
    loadYaml(readFileSync('.github/workflows/pr-visual-review.yml', 'utf8'))
  );
  const steps = workflow.jobs.capture.steps;
  const route = workflow.jobs.route.steps.find(step => step.id === 'route');
  const chromium = steps.find(
    step => step.name === 'Setup Playwright Chromium'
  );
  for (const folder of ['mac', 'macos']) {
    expect(workflow.on).toEqual({ workflow_call: null }); // every PR runs it
    expect(
      steps.findIndex(step => step.name === 'Restore changed files')
    ).toBeLessThan(steps.indexOf(chromium));
    const dir = await mkdtemp(join(tmpdir(), 'native-visual-admission-'));
    const out = join(dir, 'artifacts');
    const head = 'a'.repeat(40);
    const changed = `apps/${folder}/Jovie/ContactsView.swift`;
    const routeEnv = {
      RUNNER_TEMP: dir,
      PR_VISUAL_OUT: out,
      GITHUB_OUTPUT: join(dir, 'outputs'),
      MERGE_BASE_AVAILABLE: 'true',
      HEAD_SHA: head,
      BASE_REF: 'main',
      BASE_SHA: head,
    };
    const env = { ...process.env, ...routeEnv };
    try {
      await mkdir(out);
      await writeFile(join(dir, 'changed-files.txt'), `${changed}\n`);
      const script = route.run.match(
        /node --input-type=module - <<'NODE'\n([\s\S]*?)\nNODE/
      )[1];
      await runRouteScript(script, dir, routeEnv);
      const outputs = await readFile(env.GITHUB_OUTPUT, 'utf8');
      expect(outputs).toContain('has_routes=false');
      const routing = JSON.parse(
        await readFile(join(out, 'routing.json'), 'utf8')
      );
      expect(routing).toMatchObject({
        routes: [],
        review_status: 'unavailable',
        missingCoverage: [{ file: changed }],
      });
      for (const step of [
        chromium,
        ...steps.filter(step =>
          ['build', 'server', 'routed_capture'].includes(step.id)
        ),
      ]) {
        expect(step.if).toContain("needs.route.outputs.has_routes == 'true'");
      }
      const gate = steps.find(
        step => step.name === 'Enforce visual evidence (fail-closed)'
      );
      expect(gate.if).toBe('always()');
      expect(steps.find(step => step.id === 'upload').if).toBe('always()');
      const checked = spawnSync(
        process.execPath,
        ['.github/scripts/pr-visual-evidence-gate.mjs'],
        {
          env: {
            ...env,
            PR_VISUAL_EXPECTED_HEAD_SHA: head,
            BUILD_OUTCOME: 'skipped',
            SERVER_OUTCOME: 'skipped',
            CAPTURE_OUTCOME: 'skipped',
          },
          encoding: 'utf8',
          timeout: 10000,
        }
      );
      expect(checked.status).toBe(1);
      const outcome = JSON.parse(
        await readFile(join(out, 'advisory-outcome.json'), 'utf8')
      );
      expect(outcome.status).toBe('unavailable');
      expect(outcome.missingEvidence).toContain(
        `unsupported-surface:${changed}`
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});
