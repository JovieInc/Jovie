#!/usr/bin/env node
// Scoped rules declare their own `paths:` frontmatter; this derives the scope
// list from the rule files themselves, so adding a rule edits no shared record.
// Default mode checks the working tree; --staged checks the git index.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const RULES_DIR = '.claude/rules';
const RULE_FRONTMATTER = /^---\npaths: (.+)\n---\n\n([\s\S]*)$/;

export function collectRuleScopes(files, read) {
  const sorted = [...files].sort();
  if (sorted.length === 0) throw new Error(`${RULES_DIR}: no scoped rules`);
  const duplicate = sorted.find((file, i) => file === sorted[i - 1]);
  if (duplicate) throw new Error(`${duplicate}: duplicate scoped rule`);
  return sorted.map(file => {
    const match = read(file).match(RULE_FRONTMATTER);
    if (!match) throw new Error(`${file}: invalid scoped-rule frontmatter`);
    let paths;
    try {
      paths = JSON.parse(match[1]);
    } catch {
      throw new Error(`${file}: paths must be a JSON array`);
    }
    if (
      !Array.isArray(paths) ||
      paths.length === 0 ||
      paths.some(path => typeof path !== 'string' || !path.trim())
    )
      throw new Error(`${file}: paths must be nonempty strings`);
    return { file, paths };
  });
}

export function readRuleScopes(root, { staged = false } = {}) {
  const git = argv =>
    execFileSync('git', argv, {
      maxBuffer: 256 * 1024 * 1024,
      cwd: root,
      encoding: 'utf8',
    });
  const files = staged
    ? git(['ls-files', '--cached', '-z', '--', RULES_DIR])
        .split('\0')
        .filter(file => file.endsWith('.md'))
    : readdirSync(resolve(root, RULES_DIR))
        .filter(file => file.endsWith('.md'))
        .map(file => `${RULES_DIR}/${file}`);
  const read = file =>
    staged
      ? git(['show', `:${file}`])
      : readFileSync(resolve(root, file), 'utf8');
  return collectRuleScopes(files, read);
}

function runRuleScopes(root, args) {
  if (args.some(arg => arg !== '--staged'))
    throw new Error(
      'Usage: rule-scopes.mjs [--staged] (checks working tree or git index)'
    );
  return readRuleScopes(root, { staged: args.includes('--staged') });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    runRuleScopes(process.cwd(), process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
