import { writeFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export function collectVitestDurations({ modules, root, complete, profile }) {
  const rows = [];
  const excluded = { skipped: 0, nonClean: 0 };
  for (const module of modules) {
    const file = relative(root, module.moduleId).split(sep).join('/');
    const project = module.project.name;
    const occurrences = new Map();
    let clean = module.state() === 'passed';
    let cleanCases = 0;
    for (const test of module.children.allTests()) {
      const title = test.fullName;
      const occurrence = occurrences.get(title) ?? 0;
      occurrences.set(title, occurrence + 1);
      const state = test.result().state;
      if (state === 'skipped') {
        excluded.skipped++;
        continue;
      }
      const timing = test.diagnostic();
      if (
        state !== 'passed' ||
        test.options.fails ||
        !timing ||
        timing.retryCount > 0 ||
        timing.repeatCount > 0
      ) {
        excluded.nonClean++;
        clean = false;
        continue;
      }
      cleanCases++;
      rows.push({
        kind: 'case',
        file,
        project,
        title,
        occurrence,
        durationMs: timing.duration,
      });
    }
    if (clean && cleanCases > 0) {
      rows.push({
        kind: 'file',
        file,
        project,
        title: '',
        durationMs: module.diagnostic().duration,
      });
    }
  }
  return { profile, complete, excluded, rows };
}

export default class VitestDurationReporter {
  onTestRunEnd(modules, errors, reason) {
    const output = process.env.JOVIE_TEST_DURATION_REPORT;
    const profile = process.env.JOVIE_TEST_DURATION_PROFILE;
    if (!output || !profile) {
      throw new Error(
        'Vitest duration reporter requires JOVIE_TEST_DURATION_REPORT and JOVIE_TEST_DURATION_PROFILE'
      );
    }
    writeFileSync(
      output,
      JSON.stringify(
        collectVitestDurations({
          modules,
          root: repoRoot,
          complete: reason === 'passed' && errors.length === 0,
          profile,
        })
      )
    );
  }
}
