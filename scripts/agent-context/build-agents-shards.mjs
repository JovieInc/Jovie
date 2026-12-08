import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeSectionLinks,
  splitTopLevelSections,
} from './prove-agents-split.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');

const sourcePath = resolve(
  HERE,
  'fixtures/agents-md-pre-split-AGENTS.md'
);
const manifest = JSON.parse(
  readFileSync(resolve(HERE, 'agents-split-manifest.json'), 'utf8')
);

const full = readFileSync(sourcePath, 'utf8');
const sections = splitTopLevelSections(full);

const baseline = [];
for (const [shard, headings] of Object.entries(manifest)) {
  let body = '';
  for (const heading of headings) {
    const section = sections.get(heading);
    if (!section)
      throw new Error(`missing section in pre-split AGENTS.md: ${heading}`);
    body += section;
    const hash = createHash('sha256')
      .update(normalizeSectionLinks(section))
      .digest('hex');
    baseline.push({ heading, sha256: hash, shard });
  }
  const out = resolve(REPO_ROOT, shard);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, body.endsWith('\n') ? body : `${body}\n`);
}

writeFileSync(
  resolve(HERE, 'agents-sections.json'),
  `${JSON.stringify(baseline, null, 2)}\n`
);
console.log(
  `Wrote ${baseline.length} section hashes and ${Object.keys(manifest).length} shards.`
);
