#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BASELINE = 'scripts/invariants/table-chip-ratchet.baseline.json';
const WEB = 'apps/web';
export const WEB_INVENTORY_MAX_BUFFER = 64 * 1024 * 1024;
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

export function listTrackedWebFiles(run = execFileSync) {
  return run('git', ['ls-files', '-z', WEB], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: WEB_INVENTORY_MAX_BUFFER,
  }).split('\0');
}

function scan() {
  const files = listTrackedWebFiles();
  const found = {};
  for (const file of files) {
    if (!file.endsWith('.tsx') || excluded.test(file)) continue;
    let text;
    try {
      text = readFileSync(resolve(ROOT, file), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    const count = countSource(file, text);
    if (count) found[file] = count;
  }

  return found;
}

function main() {
  const found = scan();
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
  main();
}
