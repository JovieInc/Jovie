import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeSectionLinks,
  relativizeShardMarkdownLinks,
  splitTopLevelSections,
} from './prove-agents-split.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');

function main() {
  const sourcePath = resolve(HERE, 'fixtures/agents-md-pre-split-AGENTS.md');
  const manifest = JSON.parse(
    readFileSync(resolve(HERE, 'agents-split-manifest.json'), 'utf8')
  );

  const full = readFileSync(sourcePath, 'utf8');
  const sections = splitTopLevelSections(full);

  const baseline = [];
  for (const [shard, headings] of Object.entries(manifest)) {
    if (shard === 'AGENTS.md') continue;
    let body = '';
    for (const heading of headings) {
      const section = sections.get(heading);
      if (!section) {
        console.warn(
          `skip ${heading} in ${shard} (not in pre-split fixture; keep on-disk shard)`
        );
        continue;
      }
      body += section;
      const hash = createHash('sha256')
        .update(normalizeSectionLinks(section))
        .digest('hex');
      baseline.push({ heading, sha256: hash, shard });
    }
    if (!body) continue;
    const out = resolve(REPO_ROOT, shard);
    mkdirSync(dirname(out), { recursive: true });
    const relativized = relativizeShardMarkdownLinks(shard, body);
    writeFileSync(
      out,
      relativized.endsWith('\n') ? relativized : `${relativized}\n`
    );
  }

  const existingBaseline = JSON.parse(
    readFileSync(resolve(HERE, 'agents-sections.json'), 'utf8')
  );
  const merged = [];
  const freshHeadings = new Set(baseline.map(row => row.heading));
  for (const row of baseline) merged.push(row);
  for (const row of existingBaseline) {
    if (!freshHeadings.has(row.heading)) merged.push(row);
  }

  writeFileSync(
    resolve(HERE, 'agents-sections.json'),
    `${JSON.stringify(merged, null, 2)}\n`
  );
  console.log(
    `Wrote ${merged.length} section hashes (${baseline.length} from fixture).`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
