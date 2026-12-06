import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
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

  it('names a missing active direction', () => {
    expect(() => buildRefPack(root, 'unknown-surface')).toThrow(
      'no-active-direction'
    );
  });

  it('fails when the requested route has no approved stills', () => {
    expect(() =>
      buildRefPack(root, 'homepage', '/not-a-homepage-route')
    ).toThrow('no-approved-screens');
  });
});
