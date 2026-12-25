#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/design-authority-interactive-baseline.json","semantic":"unreviewed"}
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { checkCensus } from './design-surface-census.mjs';

import {
  findDesignInvariantProjectionViolations,
  readDesignAgentContract,
} from './invariants/design-agent-contract.mjs';

// Invariant consumer: JOV-INV-019.

export const TASTE_SHEET = 'docs/design-system/TASTE.md';
export const TASTE_POINTER_FILES = [
  'DESIGN.md',
  '.claude/rules/ui.md',
  'docs/marketing/AGENT_GUIDE.md',
  '.claude/skills/design-system/SKILL.md',
];

const ACTIVE_AUTHORITY_FILES = [
  'DESIGN.md',
  '.claude/rules/ui.md',
  'docs/marketing/AGENT_GUIDE.md',
  '.agents/skills/gstack/design-canonical/SKILL.md.tmpl',
  '.agents/skills/gstack/design-consultation/SKILL.md.tmpl',
  '.claude/skills/design-system/SKILL.md',
  '.claude/figma-design-rules.md',
  'docs/design/FIGMA_VARIABLES.md',
  'docs/pen-stills/PEN_VARIABLES.md',
  TASTE_SHEET,
];

const STALE_ACTIVE_PATTERNS = [
  /Use System A for/i,
  /dark-only System A/i,
  /rotate per section/i,
  /accent (?:goes|color) on (?:the )?title text/i,
  /Instrument Serif|Source Serif|Fraunces/i,
  /Inter,.*never recommend as primary/i,
  /Figma is the canonical design canvas/i,
  /\|\s*\*{0,2}Figma\*{0,2}\s*\|\s*Approved composition reference/i,
];

const SERIF_NAME_DECLARATION =
  /font-serif|ui-serif|--font-serif|Instrument Serif|Source Serif|SourceSerif|\bGeorgia\b|\bTimes New Roman\b|font(?:-family|Family)[^\n]*(?<!sans-)\bserif\b/i;
const SERIF_SHORTHAND_DECLARATION = /\bfont\s*:[^\n]*(?<!sans-)\bserif\b/i;

const SERIF_EXCEPTION_KEYS = ['path', 'match', 'kind', 'owner', 'reason'];
const SERIF_EXCEPTION_KINDS = ['ugc', 'media'];

export function validateSerifException(exception) {
  if (!exception || typeof exception !== 'object') {
    throw new Error('serif exception must be an object');
  }
  for (const key of SERIF_EXCEPTION_KEYS) {
    if (typeof exception[key] !== 'string' || exception[key].trim() === '') {
      throw new Error(`serif exception requires ${key}`);
    }
  }
  if (/[*?{}[\]]/.test(exception.path)) {
    throw new Error(`serif exception paths must be exact: ${exception.path}`);
  }
  if (/[*?]/.test(exception.match)) {
    throw new Error(
      `serif exception matches must be exact: ${exception.match}`
    );
  }
  if (/^serif$/i.test(exception.match)) {
    throw new Error(
      `serif exception matches must identify a concrete declaration: ${exception.match}`
    );
  }
  if (!SERIF_EXCEPTION_KINDS.includes(exception.kind)) {
    throw new Error(
      `serif exception kind must be ugc or media: ${exception.path}`
    );
  }
  return { ...exception, used: false };
}

export function isSerifDeclaration(line, isTemplate = false) {
  const templateRecommendation =
    /Instrument Serif|Source Serif|SourceSerif|\bGeorgia\b|\bTimes New Roman\b/i;
  if (isTemplate) return templateRecommendation.test(line);
  return (
    SERIF_NAME_DECLARATION.test(line) || SERIF_SHORTHAND_DECLARATION.test(line)
  );
}

export function hasExactSerifException(exceptions, relativePath, line) {
  return exceptions.find(
    item => item.path === relativePath && line.includes(item.match)
  );
}

export function rawInteractiveCounts(file, source) {
  const counts = {};
  if (
    !/^apps\/web\/(?:app\/app\/\(shell\)\/settings\/|components\/shell\/|components\/features\/dashboard\/.*[Ss]ettings)/.test(
      file
    ) ||
    !file.endsWith('.tsx') ||
    /\.(?:test|spec|stories)\./.test(file)
  )
    return counts;
  const { Latest } = ts.ScriptTarget;
  const { TSX } = ts.ScriptKind;
  const ast = ts.createSourceFile(file, source, Latest, true, TSX);
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(ast);
      if (['button', 'input', 'select'].includes(tag))
        counts[tag] = (counts[tag] ?? 0) + 1;
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return counts;
}

export function interactiveRatchetViolations(sources, baseline) {
  const violations = [];
  const current = Object.fromEntries(
    Object.entries(sources).flatMap(([file, source]) =>
      Object.entries(rawInteractiveCounts(file, source)).map(([tag, count]) => [
        `${file}:<${tag}>`,
        count,
      ])
    )
  );
  for (const key of Object.keys({ ...current, ...baseline })) {
    const actual = current[key] ?? 0;
    const limit = baseline[key] ?? 0;
    if (actual > limit)
      violations.push(
        `${key}: raw control count ${actual} exceeds baseline ${limit}; use shared primitives`
      );
    if (actual < limit)
      violations.push(
        `${key}: shrink raw control baseline from ${limit} to ${actual}`
      );
  }
  return violations;
}

function readSerifExceptions(repoRoot) {
  const exceptionPath = path.join(
    repoRoot,
    'scripts/design-authority-exceptions.json'
  );
  const parsed = JSON.parse(readFileSync(exceptionPath, 'utf8'));
  if (!Array.isArray(parsed.serif))
    throw new Error('serif exceptions must be an array');
  return parsed.serif.map(validateSerifException);
}

function trackedFiles(repoRoot) {
  return execFileSync('git', ['ls-files'], {
    maxBuffer: 256 * 1024 * 1024,
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
}

export function findDesignManifestProjectionViolations(
  repoRoot,
  designAgentContract = readDesignAgentContract(repoRoot)
) {
  const manifest = readFileSync(
    path.join(repoRoot, 'docs/llms-design-manifest.txt'),
    'utf8'
  );
  return findDesignInvariantProjectionViolations(
    manifest,
    designAgentContract
  ).map(detail => `docs/llms-design-manifest.txt: ${detail}`);
}

export function tastePointerViolations(repoRoot) {
  return TASTE_POINTER_FILES.filter(relativePath => {
    const head = readFileSync(path.join(repoRoot, relativePath), 'utf8')
      .split('\n')
      .slice(0, 12)
      .join('\n');
    return !head.includes('design-system/TASTE.md');
  }).map(
    relativePath =>
      `${relativePath}: must open by pointing to ${TASTE_SHEET} (read first, it wins)`
  );
}

export function findDesignAuthorityViolations(repoRoot = process.cwd()) {
  const violations = [];
  const serifExceptions = readSerifExceptions(repoRoot);
  const baseline = JSON.parse(
    readFileSync(
      path.join(repoRoot, 'scripts/design-authority-interactive-baseline.json'),
      'utf8'
    )
  );
  const sources = Object.fromEntries(
    trackedFiles(repoRoot)
      .filter(file => file.startsWith('apps/web/') && file.endsWith('.tsx'))
      .map(file => [file, readFileSync(path.join(repoRoot, file), 'utf8')])
  );
  violations.push(...interactiveRatchetViolations(sources, baseline));
  for (const relativePath of ACTIVE_AUTHORITY_FILES) {
    const source = readFileSync(path.join(repoRoot, relativePath), 'utf8');
    for (const pattern of STALE_ACTIVE_PATTERNS) {
      if (pattern.test(source)) violations.push(`${relativePath}: ${pattern}`);
    }
  }
  violations.push(...tastePointerViolations(repoRoot));

  violations.push(...findDesignManifestProjectionViolations(repoRoot));

  const productFiles = trackedFiles(repoRoot).filter(file => {
    if (!/^(apps|packages)\//.test(file)) return false;
    if (!/\.(?:ts|tsx|js|jsx|mjs|cjs|css|scss|html|svg|swift)$/.test(file))
      return false;
    if (
      /(?:^|\/)(?:tests?|fixtures?|snapshots?|generated|dist|build)(?:\/|$)/.test(
        file
      )
    )
      return false;
    if (/\.(?:test|spec|stories)\./.test(file)) return false;
    return true;
  });
  productFiles.push(
    '.agents/skills/gstack/design-canonical/SKILL.md.tmpl',
    '.agents/skills/gstack/design-consultation/SKILL.md.tmpl',
    '.agents/skills/gstack/design-html/SKILL.md.tmpl'
  );

  for (const relativePath of [...new Set(productFiles)]) {
    const lines = readFileSync(path.join(repoRoot, relativePath), 'utf8').split(
      '\n'
    );
    lines.forEach((line, index) => {
      const isTemplate = relativePath.endsWith('.md.tmpl');
      if (isSerifDeclaration(line, isTemplate)) {
        const exception = hasExactSerifException(
          serifExceptions,
          relativePath,
          line
        );
        if (exception) exception.used = true;
        else violations.push(`${relativePath}:${index + 1}: serif declaration`);
      }
    });
  }
  for (const exception of serifExceptions) {
    if (!exception.used) {
      violations.push(
        `${exception.path}: stale serif exception ${exception.match}`
      );
    }
  }
  return violations;
}

if (process.argv[1] === import.meta.filename) {
  const violations = findDesignAuthorityViolations();
  try {
    const { summary } = checkCensus();
    console.log(`Surface census: ${JSON.stringify(summary)}`);
  } catch (error) {
    violations.push(`Surface census: ${error.message}`);
  }
  if (violations.length > 0) {
    console.error(violations.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Design authority and no-serif ratchets passed.');
  }
}
