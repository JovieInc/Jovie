#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/invariants/table-chip-ratchet.baseline.json","semantic":"combine-safe"}
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BASELINE = 'scripts/invariants/table-chip-ratchet.baseline.json';
const WEB = 'apps/web';
const canonical = new Set([
  'StackableBadgeGroup',
  'DspBadge',
  'DspBadgeStack',
  'DspStatusBadgeStack',
  'AudienceTypeBadge',
  'AudienceTouringBadge',
  'VerifiedBadge',
]);
const tableTags = new Set([
  'table',
  'td',
  'th',
  'Table',
  'TableCell',
  'DataGrid',
]);
const tableFile =
  /(?:Table|(?:^|[/-])table)[^/]*\.tsx$|(?:^|[/-])columns?(?:[./-]|$)|Cell\.tsx$|\/table[^/]*\/(?:atoms|cells)\//u;
const tableChrome =
  /(?:Toolbar|Header|Filter(?:Dropdown)?|Specimen|\/TableCountBadge)\.tsx$/u;
const excluded =
  /(?:^|\/)(?:__tests__|tests|fixtures|generated)\/|\.(?:test|spec|stories)\.tsx$/u;
const rounded = /(?:^|\s)rounded(?:-\S+)?(?=\s|$)/u;
const background = /(?:^|\s)bg-(?!transparent\b|current\b)\S+/u;
const chipClass = /(?:^|\s)[\w-]+-(?:pill|chip|badge)(?=\s|$)/u;
const padding = /(?:^|\s)p(?:x|s|e)?-\S+/u;

function classTokens(node) {
  if (ts.isStringLiteral(node) || ts.isTemplateLiteralToken(node)) {
    return node.text;
  }
  return node.getChildren().map(classTokens).join(' ');
}

export function countSource(file, text) {
  const tablePath = tableFile.test(file) && !tableChrome.test(file);
  if (!tablePath && !/table|<t[dh]\b|DataGrid/iu.test(text)) {
    return 0;
  }
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const aliases = new Map();
  let count = 0;

  function visit(node, inTable) {
    if (ts.isImportSpecifier(node) && node.propertyName) {
      aliases.set(node.name.text, node.propertyName.text);
    }

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const name = node.tagName.getText(source).split('.').at(-1);
      const tag = aliases.get(name) ?? name;
      if (inTable && !canonical.has(tag)) {
        const className = node.attributes.properties.find(
          prop =>
            ts.isJsxAttribute(prop) && prop.name.getText(source) === 'className'
        );
        const classes =
          className && ts.isJsxAttribute(className) && className.initializer
            ? classTokens(className.initializer)
            : '';
        const chipTag = /(?:Badge|Pill|Chip)(?:Stack|Group)?$/u.test(tag);
        const chipClasses =
          /^(?:span|div)$/u.test(tag) &&
          (chipClass.test(classes) ||
            (rounded.test(classes) &&
              background.test(classes) &&
              padding.test(classes)));
        if (chipTag || chipClasses) count += 1;
      }
    }

    if (ts.isJsxElement(node)) {
      const name = node.openingElement.tagName
        .getText(source)
        .split('.')
        .at(-1);
      inTable ||= tableTags.has(aliases.get(name) ?? name);
    }
    ts.forEachChild(node, child => visit(child, inTable));
  }

  visit(source, tablePath);
  return count;
}

export function compare(found, baseline) {
  const violations = Object.entries(found).filter(
    ([file, count]) => count > (baseline[file] ?? 0)
  );
  const shrinkable = Object.entries(baseline).filter(
    ([file, count]) => (found[file] ?? 0) < count
  );
  return { violations, shrinkable };
}

export async function* parseNulDelimited(stream) {
  let remainder = Buffer.alloc(0);
  for await (const chunk of stream) {
    const bytes = remainder.length ? Buffer.concat([remainder, chunk]) : chunk;
    let start = 0;
    let end;
    while ((end = bytes.indexOf(0, start)) !== -1) {
      if (end > start) yield bytes.subarray(start, end).toString('utf8');
      start = end + 1;
    }
    remainder = bytes.subarray(start);
  }

  if (remainder.length) {
    throw new Error('NUL-delimited tracked-file output ended mid-path');
  }
}

export async function* listTrackedFiles(root = ROOT) {
  const child = spawn('git', ['ls-files', '-z', WEB], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exit = new Promise(resolveExit => {
    child.once('error', error => resolveExit({ error }));
    child.once('close', (code, signal) => resolveExit({ code, signal }));
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => {
    stderr = `${stderr}${chunk}`.slice(-4096);
  });

  for await (const file of parseNulDelimited(child.stdout)) yield file;

  const { code, signal, error } = await exit;
  if (error) throw error;
  if (code !== 0) {
    throw new Error(
      `git ls-files -z ${WEB} failed (${signal ?? code}): ${stderr.trim()}`
    );
  }
}

export async function scanFiles(files, readSource) {
  const found = {};
  for await (const file of files) {
    if (!file.endsWith('.tsx') || excluded.test(file)) continue;
    let text;
    try {
      text = readSource(file);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    const count = countSource(file, text);
    if (count) found[file] = count;
  }

  return found;
}

async function scan() {
  return scanFiles(listTrackedFiles(), file =>
    readFileSync(resolve(ROOT, file), 'utf8')
  );
}

async function main() {
  const found = await scan();
  const path = resolve(ROOT, BASELINE);
  const baseline = JSON.parse(readFileSync(path, 'utf8'));
  const { violations, shrinkable } = compare(found, baseline);
  for (const [file, count] of violations) {
    console.error(
      `table-chip-ratchet: ${file} has ${count} rival chip usages (allowed ${baseline[file] ?? 0}). Use StackableBadgeGroup or a typed wrapper.`
    );
  }
  if (violations.length) {
    process.exitCode = 1;
    return;
  }

  if (process.argv.includes('--write')) {
    writeFileSync(path, `${JSON.stringify(found, null, 2)}\n`);
  } else if (shrinkable.length) {
    console.log(
      'table-chip-ratchet: run with --write to record reduced counts.'
    );
  }

  const total = Object.values(found).reduce((sum, count) => sum + count, 0);
  console.log(
    `table-chip-ratchet: ${total} rival chip usages across ${Object.keys(found).length} files`
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
