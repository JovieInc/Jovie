import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { references } from './check.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** @param {import('node:test').TestContext} t */
export function checkEvalFixture(t) {
  const dir = mkdtempSync(resolve(tmpdir(), 'context-eval-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of [
    'DESIGN.md',
    'docs/agent-context/README.md',
    '.claude/rules/gstack.md',
    ...references,
  ]) {
    mkdirSync(dirname(resolve(dir, file)), { recursive: true });
    writeFileSync(resolve(dir, file), '# Valid\n');
  }
  mkdirSync(resolve(dir, 'canon'), { recursive: true });
  writeFileSync(resolve(dir, 'canon/OPERATING_SYSTEM.md'), '# OS\n');
  writeFileSync(resolve(dir, 'canon/FLEET.md'), '# Fleet\n');
  mkdirSync(resolve(dir, '.claude/skills/vercel-ecosystem'), {
    recursive: true,
  });
  writeFileSync(
    resolve(dir, '.claude/skills/vercel-ecosystem/SKILL.md'),
    '# Valid\n'
  );
  for (const file of [
    'docs/agents/design-system.md',
    'docs/design-system/INVARIANTS_TO_CODE.md',
    'docs/design-system/generator-rules/index.md',
    '.claude/rules/ui.md',
  ]) {
    mkdirSync(dirname(resolve(dir, file)), { recursive: true });
    writeFileSync(resolve(dir, file), '# Valid\n');
  }
  writeFileSync(
    resolve(dir, 'CLAUDE.md'),
    readFileSync(resolve(root, 'AGENTS.md'))
  );
  symlinkSync('CLAUDE.md', resolve(dir, 'AGENTS.md'));
  mkdirSync(resolve(dir, 'scripts/agent-context'), { recursive: true });
  for (const file of [
    'scripts/agent-context/agents-split-manifest.json',
    'scripts/agent-context/agents-sections.json',
  ]) {
    writeFileSync(resolve(dir, file), readFileSync(resolve(root, file)));
  }
  const manifest = JSON.parse(
    readFileSync(
      resolve(root, 'scripts/agent-context/agents-split-manifest.json'),
      'utf8'
    )
  );
  for (const shard of Object.keys(manifest)) {
    if (shard === 'AGENTS.md') continue;
    mkdirSync(dirname(resolve(dir, shard)), { recursive: true });
    writeFileSync(resolve(dir, shard), readFileSync(resolve(root, shard)));
  }
  return dir;
}

export const checkEvalRoot = root;
