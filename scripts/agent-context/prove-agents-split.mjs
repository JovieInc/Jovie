import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '..', '..');

/** @param {string} text */
export function normalizeSectionLinks(text) {
  return text.replace(/\]\([^)]*\)/g, '](link)').trim();
}

const SKIP_LINK_PREFIX = /^(?:https?:|mailto:|tel:|#|\.\.\/)/u;

/** Markdown under docs/agents/ is read beside shards; links need ../../ to resolve. */
export function relativizeShardMarkdownLinks(shardRelativePath, body) {
  if (!shardRelativePath.startsWith('docs/agents/')) return body;
  return body.replace(/\]\(([^)]+)\)/g, (_full, raw) => {
    const trimmed = raw.trim();
    const hashIdx = trimmed.indexOf('#');
    const pathPart = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
    const hash = hashIdx >= 0 ? trimmed.slice(hashIdx) : '';
    if (!pathPart || SKIP_LINK_PREFIX.test(pathPart)) return `](${raw})`;
    const normalized = pathPart.replace(/^\.\//u, '');
    return `](../../${normalized}${hash})`;
  });
}

/** @param {string} text */
export function splitTopLevelSections(text) {
  const parts = text.split(/(?=^## )/m);
  const sections = new Map();
  for (const part of parts) {
    if (!part.startsWith('## ')) continue;
    const heading = part.match(/^## .+$/m)?.[0];
    if (!heading) continue;
    sections.set(heading, part);
  }
  return sections;
}

/**
 * @param {string} [root]
 * @returns {{ ok: boolean, errors: string[], sections: number }}
 */
export function proveAgentsSplit(root = REPO_ROOT) {
  const errors = [];
  const baselinePath = resolve(
    root,
    'scripts/agent-context/agents-sections.json'
  );
  if (!existsSync(baselinePath)) {
    return {
      ok: false,
      errors: ['missing scripts/agent-context/agents-sections.json'],
      sections: 0,
    };
  }
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const manifest = JSON.parse(
    readFileSync(
      resolve(root, 'scripts/agent-context/agents-split-manifest.json'),
      'utf8'
    )
  );

  /** @type {Map<string, string>} */
  const located = new Map();
  for (const [shard, headings] of Object.entries(manifest)) {
    const shardPath = resolve(root, shard);
    if (!existsSync(shardPath)) {
      errors.push(`missing shard ${shard}`);
      continue;
    }
    const shardSections = splitTopLevelSections(
      readFileSync(shardPath, 'utf8')
    );
    for (const heading of headings) {
      if (!shardSections.has(heading)) {
        errors.push(`${shard}: missing section ${heading}`);
        continue;
      }
      if (located.has(heading)) {
        errors.push(
          `duplicate section ${heading} in ${located.get(heading)} and ${shard}`
        );
      }
      located.set(heading, shard);
      const body = shardSections.get(heading);
      const hash = createHash('sha256')
        .update(normalizeSectionLinks(body))
        .digest('hex');
      const expected = baseline.find(row => row.heading === heading);
      if (!expected) {
        errors.push(`unexpected section ${heading} (not in baseline)`);
        continue;
      }
      if (hash !== expected.sha256) {
        errors.push(
          `${heading}: content changed (expected ${expected.sha256}, got ${hash})`
        );
      }
    }
  }

  for (const { heading } of baseline) {
    if (!located.has(heading)) {
      errors.push(`baseline section missing from shards: ${heading}`);
    }
  }

  return { ok: errors.length === 0, errors, sections: baseline.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = proveAgentsSplit(process.cwd());
  for (const error of result.errors) console.error(`::error::${error}`);
  console.log(
    JSON.stringify(
      { ok: result.ok, sections: result.sections, errors: result.errors },
      null,
      2
    )
  );
  process.exitCode = result.ok ? 0 : 1;
}
