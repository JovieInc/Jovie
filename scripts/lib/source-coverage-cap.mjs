import { appendFileSync } from 'node:fs';
import { posix } from 'node:path';

export const MAX_SOURCE_COVERAGE_TEST_FILES = 128;

export function selectSourceCoverageTests({
  affectedTests,
  relatedTests,
  coverageSources = [],
}) {
  const affected = [...new Set(affectedTests)].sort();
  const maxTestFiles = MAX_SOURCE_COVERAGE_TEST_FILES;
  if (affected.length <= maxTestFiles) {
    return { tests: affected, notice: null };
  }
  const related = new Set(relatedTests);
  const sourceNames = new Set(
    coverageSources.map(path => posix.basename(path).replace(/\.[^.]+$/, ''))
  );
  const rank = path => {
    if (!related.has(path)) return 2;
    const name = posix.basename(path).replace(/\.(?:test|spec)\.[^.]+$/, '');
    return sourceNames.has(name) ? 0 : 1;
  };
  const tests = affected
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, maxTestFiles);
  return {
    tests,
    notice: {
      schema: 'jovie.source-coverage-cap/v1',
      maxTestFiles,
      affectedTestFiles: affected.length,
      selectedTestFiles: tests.length,
      fullCoverage: 'main/nightly',
    },
  };
}

export function emitSourceCoverageCapNotice(
  notice,
  { log = console.log, summaryPath = process.env.GITHUB_STEP_SUMMARY } = {}
) {
  if (!notice) return;
  const json = JSON.stringify(notice);
  log(json);
  if (summaryPath) {
    appendFileSync(
      summaryPath,
      `### Source coverage test-file cap\n\n` +
        `Running ${notice.selectedTestFiles} of ${notice.affectedTestFiles} affected test files (cap: ${notice.maxTestFiles}). ` +
        `The changed-line ratchet still checks the entire patch. Full suite coverage runs on main/nightly.\n\n` +
        `\`\`\`json\n${json}\n\`\`\`\n\n`
    );
  }
}
