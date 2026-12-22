import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  referencePackRequirement,
  verifyReferencePack,
} from '../../../scripts/lib/pr-reference-pack.mjs';
import { buildRefPack, runRefPack } from './design-ref-pack';

const root = join(import.meta.dirname, '../../..');

describe('design reference packs', () => {
  it('builds a deterministic homepage pack using approved stills', () => {
    const pack = buildRefPack(root, 'homepage', '/');

    expect(pack).toEqual(buildRefPack(root, 'homepage', '/'));
    expect(pack.packId).toMatch(/^[a-f0-9]{64}$/);
    expect(pack.screens.length).toBeGreaterThanOrEqual(3);
    expect(pack.screens.every(screen => screen.route === '/')).toBe(true);
    expect(pack.screens.some(screen => screen.path.endsWith('/hero.png'))).toBe(
      true
    );
    expect(pack.tokens.names).toContain('text.primary');
    expect(pack.components).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'footers' })])
    );
    expect(pack.direction.id).toBe('one-light');
    expect(pack.references.length).toBeGreaterThan(0);
  });

  it('writes the manifest and prints JSON, a path, or an agent prompt', () => {
    const directory = mkdtempSync(join(tmpdir(), 'jovie-ref-pack-'));
    const args = ['--surface', 'Homepage', '--route', '/'];
    try {
      const json = runRefPack([...args, '--json'], root, directory);
      const { packId } = JSON.parse(json);
      const file = join(directory, `${packId}.json`);
      expect(readFileSync(file, 'utf8')).toBe(`${json}\n`);
      expect(runRefPack(args, root, directory)).toBe(relative(root, file));

      const prompt = runRefPack([...args, '--prompt'], root, directory);
      expect(prompt).toContain(packId);
      expect(prompt.match(/^- Review /gm)).toHaveLength(5);
      expect(prompt).toContain('- Avoid ');
      expect(() =>
        runRefPack([...args, '--json', '--prompt'], root, directory)
      ).toThrow('usage:');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('rejects an absent or stale homepage reference pack on a rendering diff', () => {
    const files = ['apps/web/components/homepage/HomepageHero.tsx'];
    const fixture = mkdtempSync(join(tmpdir(), 'jovie-ref-pack-tokens-'));
    try {
      symlinkSync(join(root, 'canon'), join(fixture, 'canon'), 'junction');
      symlinkSync(join(root, 'docs'), join(fixture, 'docs'), 'junction');
      symlinkSync(join(root, 'apps'), join(fixture, 'apps'), 'junction');
      symlinkSync(
        join(root, 'packages'),
        join(fixture, 'packages'),
        'junction'
      );
      const tokens = readFileSync(join(root, 'design.tokens.json'), 'utf8');
      const fixtureTokens = join(fixture, 'design.tokens.json');
      writeFileSync(fixtureTokens, tokens);

      const before = buildRefPack(fixture, 'homepage', '/');
      expect(referencePackRequirement(files, '')).toMatchObject({
        error: expect.stringContaining('## Reference pack'),
      });
      const body = `## Reference pack\n- homepage: ${before.packId}`;
      expect(
        referencePackRequirement(
          ['apps/web/components/homepage/HomepageHero.test.tsx'],
          ''
        )
      ).toEqual({ required: false });
      expect(
        referencePackRequirement(['packages/ui/package.json'], '')
      ).toEqual({ required: false });
      expect(referencePackRequirement(files, body)).toEqual({
        required: true,
        id: before.packId,
      });
      expect(
        verifyReferencePack(before.packId, JSON.stringify(before))
      ).toBeNull();

      const changedTokens = tokens.replace(/#[a-fA-F0-9]{6}/, '#112233');
      expect(changedTokens).not.toBe(tokens);
      writeFileSync(fixtureTokens, changedTokens);
      const after = buildRefPack(fixture, 'homepage', '/');
      expect(verifyReferencePack(before.packId, JSON.stringify(after))).toMatch(
        /regenerate the pack/
      );
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('hashes available cert stills and records missing assets as gaps', () => {
    const fixture = mkdtempSync(join(tmpdir(), 'jovie-cert-still-'));
    try {
      for (const dir of ['canon', 'apps', 'packages', 'design.tokens.json']) {
        symlinkSync(join(root, dir), join(fixture, dir));
      }
      const stillDir = 'docs/pen-stills/golden-path';
      mkdirSync(join(fixture, stillDir), { recursive: true });
      for (const path of [
        'docs/design-system/cert-screens.json',
        'docs/design-system/component-ownership.json',
        'docs/design-system/pen-bindings.json',
        'docs/pen-stills/home',
      ]) {
        const target = join(fixture, path);
        mkdirSync(dirname(target), { recursive: true });
        symlinkSync(join(root, path), target);
      }
      const manifest = join(stillDir, 'manifest.json');
      writeFileSync(
        join(fixture, manifest),
        readFileSync(join(root, manifest))
      );
      const path = join(stillDir, 'landing.homepage.dark.1440.png');
      const bytes = readFileSync(
        join(root, 'docs/pen-stills/home/1440/hero.png')
      );

      const before = buildRefPack(fixture, 'homepage', '/');
      expect(before.gaps).toContain('cert-still-unavailable: ' + path);
      writeFileSync(join(fixture, path), bytes);

      const after = buildRefPack(fixture, 'homepage', '/');
      expect(after.gaps).not.toContain('cert-still-unavailable: ' + path);
      expect(after.screens).toContainEqual({
        route: '/',
        path,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        nodeId: 'cukwe',
        penFile: 'Jovie Design Studio — canonical.lib.pen',
        certScreen: 'landing/homepage',
      });
      expect(after.packId).not.toBe(before.packId);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('names a missing active direction', () => {
    expect(() => buildRefPack(root, 'unknown-surface')).toThrow(
      'no-active-direction: unknown-surface (gap: active art direction)'
    );
  });

  it('fails when the requested route has no approved stills', () => {
    expect(() =>
      buildRefPack(root, 'homepage', '/not-a-homepage-route')
    ).toThrow('no-approved-screens');
  });
});
