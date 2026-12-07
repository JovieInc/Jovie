// Integrity and provenance pins move only with a validated pack update.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { inScope, SHA } from './trees.mjs';

const HANDBOOK_PINS = 'docs/vendor/vercel-labs/pins.json';
const HANDBOOKS = new Set([
  'vercel-labs/web-interface-guidelines',
  'vercel-labs/writing-guidelines',
]);
const HASH = /^[a-f0-9]{64}$/;
const sha256 = data => createHash('sha256').update(data).digest('hex');

/** Validate pin ownership before any upstream file is written. */
export async function validatePackPins(
  root,
  pack,
  { verifyContent = false } = {}
) {
  if (pack.computedHash !== undefined) {
    if (!HASH.test(pack.computedHash))
      throw new Error(`${pack.name}: invalid content hash`);
    if (verifyContent) {
      const { computeSkillFolderHash } = await import(
        '../skill-governance-guard.mjs'
      );
      const actual = computeSkillFolderHash(resolve(root, pack.localPaths[0]));
      if (actual !== pack.computedHash)
        throw new Error(
          `${pack.name}: local content differs from its reviewed hash`
        );
    }
  }
  if (!pack.handbook) return;
  if (!HANDBOOKS.has(pack.handbook) || pack.source !== pack.handbook)
    throw new Error(`${pack.name}: handbook source mismatch`);
  const pins = JSON.parse(readFileSync(resolve(root, HANDBOOK_PINS), 'utf8'));
  const pin = pins.handbooks?.[pack.handbook];
  const expectedPath = `docs/vendor/${pack.handbook}/command.md`;
  if (
    !pin ||
    pin.path !== expectedPath ||
    pin.sourcePath !== 'command.md' ||
    pin.ref !== pack.ref ||
    !SHA.test(pin.ref) ||
    !HASH.test(pin.sha256) ||
    pack.upstreamPath !== '' ||
    pack.localPaths?.length !== 1 ||
    pack.localPaths[0] !== dirname(expectedPath) ||
    !Array.isArray(pack.scope?.include) ||
    pack.scope.include.some(path => path !== 'command.md') ||
    !inScope(pack.scope)('command.md')
  )
    throw new Error(
      `${pack.name}: handbook pin does not match the pack source, ref or paths`
    );
  const content = readFileSync(resolve(root, pin.path));
  if (verifyContent && sha256(content) !== pin.sha256)
    throw new Error(
      `${pack.name}: handbook content differs from its reviewed hash`
    );
}

export async function updatePins(root, pack, newRef, newVersion) {
  if (!SHA.test(newRef)) throw new Error(`${pack.name}: invalid updated ref`);
  await validatePackPins(root, pack);
  if (pack.computedHash !== undefined) {
    const { computeSkillFolderHash } = await import(
      '../skill-governance-guard.mjs'
    );
    pack.computedHash = computeSkillFolderHash(
      resolve(root, pack.localPaths[0])
    );
  }
  const lockPath = resolve(root, 'skills-lock.json');
  if (pack.lockName && existsSync(lockPath)) {
    const { computeSkillFolderHash } = await import(
      '../skill-governance-guard.mjs'
    );
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
    const entry = lock.skills?.[pack.lockName];
    if (entry) {
      if (entry.ref) entry.ref = newRef;
      if (entry.skillPath && pack.upstreamPath)
        entry.skillPath = `${pack.upstreamPath}/SKILL.md`;
      entry.computedHash = computeSkillFolderHash(
        resolve(root, pack.localPaths[0])
      );
      writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
    }
  }
  // The governance guard pins approved Vercel refs as literals; move the
  // literal in the same commit so the allowlist stays explicit in the diff.
  const guardPath = resolve(root, 'scripts/skill-governance-guard.mjs');
  const guard = existsSync(guardPath) ? readFileSync(guardPath, 'utf8') : '';
  if (guard.includes(`ref: '${pack.ref}'`)) {
    // Only the block for this skill's source/path moves; another skill on the
    // same old ref keeps its own literal until its own bump. A moved pack's
    // block still names the old path (basePath), so the path moves with it.
    const oldPath = (pack.basePath ?? pack.upstreamPath).replace(
      /[.*+?^${}()|[\]\\]/g,
      '\\$&'
    );
    const pattern = new RegExp(
      `ref: '${pack.ref}',(\\n\\s*)skillPath: '${oldPath}/SKILL\\.md'`
    );
    writeFileSync(
      guardPath,
      guard.replace(
        pattern,
        (_match, gap) =>
          `ref: '${newRef}',${gap}skillPath: '${pack.upstreamPath}/SKILL.md'`
      )
    );
  }
  if (pack.handbook) {
    const path = resolve(root, HANDBOOK_PINS);
    const pins = JSON.parse(readFileSync(path, 'utf8'));
    const pin = pins.handbooks[pack.handbook];
    pin.ref = newRef;
    pin.sha256 = sha256(readFileSync(resolve(root, pin.path)));
    writeFileSync(path, `${JSON.stringify(pins, null, 2)}\n`);
  }
  pack.previousRef = pack.ref;
  pack.ref = newRef;
  if (newVersion) pack.upstreamVersion = newVersion;
}
