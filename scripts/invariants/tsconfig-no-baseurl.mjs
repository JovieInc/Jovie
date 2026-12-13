#!/usr/bin/env node
/**
 * TS7 / tsgo requires dropping deprecated compilerOptions.baseUrl.
 * @see docs/ci/lint-typecheck-audit-2026-10-23.md (TS5102)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const TSCONFIG_NO_BASEURL_INVARIANT = 'JOV-INV-042';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BASEURL = /"baseUrl"\s*:/;

function walkTsconfigs(dir, files = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === '.next')
      continue;
    const path = join(dir, name);
    let stat;
    try {
      stat = statSync(path);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      walkTsconfigs(path, files);
      continue;
    }
    if (name.startsWith('tsconfig') && name.endsWith('.json')) {
      files.push(path);
    }
  }
  return files;
}

export function findTsconfigBaseUrlViolations(root = ROOT) {
  const violations = [];
  for (const path of walkTsconfigs(root)) {
    const text = readFileSync(path, 'utf8');
    if (BASEURL.test(text)) {
      violations.push(relative(root, path));
    }
  }
  return violations.sort();
}

function main() {
  const violations = findTsconfigBaseUrlViolations();
  if (violations.length) {
    console.error(
      `${TSCONFIG_NO_BASEURL_INVARIANT} failed: compilerOptions.baseUrl is removed in TypeScript 7 / tsgo.\n` +
        violations.map(v => `- ${v}`).join('\n')
    );
    process.exit(1);
  }
  console.log(
    `${TSCONFIG_NO_BASEURL_INVARIANT} ok (no baseUrl in tsconfig*.json)`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
