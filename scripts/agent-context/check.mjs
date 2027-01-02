import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { proveAgentsSplit } from './prove-agents-split.mjs';
import {
  evaluateRetiredMcpGuard,
  formatRetiredMcpErrors,
} from './retired-mcp-guard.mjs';
import { validateServiceConnectors } from './validate-service-connectors.mjs';

export const budgets = {
  'CLAUDE.md': 6000,
  'DESIGN.md': 18000,
  'docs/agent-context/README.md': 6500,
};
export const warnBudgets = {
  'CLAUDE.md': 4800,
};
export const references = [
  'docs/agent-context/providers.md',
  'docs/agent-context/research.md',
  'docs/agent-context/EVALS.md',
  'docs/agent-context/RESULTS.md',
  'docs/design-system/DETAILS.md',
  'docs/agents/vercel-platform.md',
  'docs/REVIEW_BAR.md',
];
// Design docs keep one copy of each `## ` section per file, each with a body.
const designDocs = ['DESIGN.md', 'docs/design-system/DETAILS.md'];
export function designSectionErrors(file, text) {
  const errors = [];
  const seen = new Set();
  for (const section of text.split(/(?=^## )/m)) {
    if (!section.startsWith('## ')) continue;
    const [heading, ...body] = section.trim().split('\n');
    if (seen.has(heading)) errors.push(`${file}: duplicate section ${heading}`);
    seen.add(heading);
    if (!body.join('\n').trim())
      errors.push(`${file}: empty section ${heading}`);
  }
  return errors;
}
export function emitBudgetErrors(errors, write = console.error, warnings = []) {
  for (const error of errors) write(`::error::${error}`);
  for (const warning of warnings) write(`::warning::${warning}`);
}
export function evaluate(root) {
  const errors = [];
  const warnings = [];
  const sizes = {};
  for (const [file, limit] of [
    ...Object.entries(budgets),
    ...references.map(
      file => /** @type {[string, number]} */ ([file, Infinity])
    ),
  ]) {
    const path = resolve(root, file);
    if (!existsSync(path)) {
      errors.push(`missing: ${file}`);
      continue;
    }
    const text = readFileSync(path, 'utf8');
    sizes[file] = Buffer.byteLength(text);
    if (sizes[file] > limit)
      errors.push(`${file}: ${sizes[file]} bytes exceeds ${limit}`);
    const warn = warnBudgets[file];
    if (
      typeof warn === 'number' &&
      sizes[file] > warn &&
      sizes[file] <= limit
    ) {
      warnings.push(`${file}: ${sizes[file]} bytes exceeds warn ${warn}`);
    }
    for (const [, target] of text.matchAll(/\[[^\]\n]*\]\(([^)]+)\)/g)) {
      if (/^(https?:|#)/.test(target)) continue;
      const local = target.split('#')[0];
      if (local && !existsSync(resolve(dirname(path), local)))
        errors.push(`${file}: broken link ${target}`);
    }
    if (designDocs.includes(file))
      errors.push(...designSectionErrors(file, text));
  }
  const manifestPath = resolve(
    root,
    'scripts/agent-context/agents-split-manifest.json'
  );
  if (!existsSync(manifestPath)) {
    errors.push('missing scripts/agent-context/agents-split-manifest.json');
  } else {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    for (const shard of Object.keys(manifest)) {
      if (!existsSync(resolve(root, shard))) {
        errors.push(`missing shard ${shard}`);
      }
    }
  }
  const proof = proveAgentsSplit(root);
  if (!proof.ok) errors.push(...proof.errors);
  for (const file of ['AGENTS.md', 'CLAUDE.md']) {
    if (!existsSync(resolve(root, file))) errors.push(`missing: ${file}`);
  }
  if (
    ['AGENTS.md', 'CLAUDE.md'].every(p => existsSync(resolve(root, p))) &&
    realpathSync(resolve(root, 'AGENTS.md')) !==
      realpathSync(resolve(root, 'CLAUDE.md'))
  ) {
    errors.push(
      'AGENTS.md must resolve to CLAUDE.md without a second policy copy'
    );
  }
  const routing = resolve(root, '.claude/rules/gstack.md');
  if (
    existsSync(routing) &&
    /gstack version takes precedence|ALWAYS invoke.*FIRST action/.test(
      readFileSync(routing, 'utf8')
    )
  ) {
    errors.push('skill routing overrides task or canon precedence');
  }
  const retiredMcp = evaluateRetiredMcpGuard(root);
  if (!retiredMcp.ok) errors.push(...formatRetiredMcpErrors(retiredMcp.hits));
  if (existsSync(resolve(root, 'canon/agent-service-connectors.jsonl'))) {
    const registry = validateServiceConnectors(root);
    if (!registry.ok) errors.push(...registry.errors);
    for (const warning of registry.warnings) {
      warnings.push(warning);
    }
  }
  return {
    ok: errors.length === 0,
    sizes,
    errors,
    warnings,
    proof,
    retiredMcp,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const result = evaluate(process.cwd());
  emitBudgetErrors(result.errors, console.error, result.warnings);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}
