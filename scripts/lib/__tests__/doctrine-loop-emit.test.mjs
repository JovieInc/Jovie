import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CLASS_ALIASES,
  isPostmortem,
  movedFamilies,
  planDispatches,
  planFromGit,
  retroClasses,
} from '../doctrine-loop-emit.mjs';

const capacity = families => JSON.stringify({ modelFamilies: { families } });
const postmortem = classes =>
  `---\nid: x\nfailure_classes: [${classes.join(', ')}]\n---\n\n# Title\n`;

describe('movedFamilies', () => {
  it('reports only families whose latest changed, including new ones', () => {
    const before = capacity({
      'anthropic:opus': { latest: 'claude-opus-5-5' },
      'openai:sol': { latest: 'gpt-6-sol' },
    });
    const after = capacity({
      'anthropic:opus': { latest: 'claude-opus-5-6' },
      'openai:sol': { latest: 'gpt-6-sol' },
      'zai:glm': { latest: 'glm-5.3' },
    });
    expect(movedFamilies(before, after)).toEqual([
      {
        family: 'anthropic:opus',
        from: 'claude-opus-5-5',
        to: 'claude-opus-5-6',
      },
      { family: 'zai:glm', from: null, to: 'glm-5.3' },
    ]);
  });

  it('is empty when only other fields change or a file is missing', () => {
    const fam = { 'anthropic:opus': { latest: 'claude-opus-5-5' } };
    expect(
      movedFamilies(
        capacity(fam),
        JSON.stringify({ modelFamilies: { families: fam }, other: 1 })
      )
    ).toEqual([]);
    expect(movedFamilies(capacity(fam), '')).toEqual([]);
  });
});

describe('retroClasses', () => {
  it('translates aliases, passes unknown classes through, dedupes and sorts', () => {
    expect(
      retroClasses([
        postmortem(['non-convergent-control-loop', 'serial-layer-discovery']),
        postmortem([
          'unowned-incident',
          'pre-merge-parity-gap',
          'serial-layer-discovery',
        ]),
      ])
    ).toEqual([
      'non-convergent-loop',
      'pre-merge-parity-gap',
      'serial-layer-discovery',
      'unowned-red',
    ]);
  });

  it('ignores documents without frontmatter or classes', () => {
    expect(retroClasses(['# no frontmatter', postmortem([])])).toEqual([]);
  });

  it('maps every alias to a different id', () => {
    for (const [from, to] of Object.entries(CLASS_ALIASES))
      expect(from).not.toBe(to);
  });
});

describe('isPostmortem', () => {
  it('accepts dated postmortems only', () => {
    expect(isPostmortem('docs/postmortems/2026-10-31-stall.md')).toBe(true);
    expect(isPostmortem('docs/postmortems/README.md')).toBe(false);
    expect(isPostmortem('docs/postmortems/TEMPLATE.md')).toBe(false);
    expect(isPostmortem('docs/postmortems/reports/x.json')).toBe(false);
    expect(isPostmortem('docs/postmortems/reports/x.md')).toBe(false);
    expect(isPostmortem('docs/other/2026-10-31-stall.md')).toBe(false);
  });
});

describe('planDispatches', () => {
  it('emits one model-released per family and one retro-batch per push', () => {
    const plan = planDispatches({
      capacityBefore: capacity({
        'a:x': { latest: '1' },
        'b:y': { latest: '1' },
      }),
      capacityAfter: capacity({
        'a:x': { latest: '2' },
        'b:y': { latest: '2' },
      }),
      postmortems: [
        {
          path: 'docs/postmortems/p.md',
          source: postmortem(['duplicate-work']),
        },
      ],
      after: 'abc',
    });
    expect(
      plan.map(d => [
        d.event_type,
        d.client_payload.model ?? d.client_payload.classes,
      ])
    ).toEqual([
      ['model-released', 'a:x'],
      ['model-released', 'b:y'],
      ['retro-batch', 'duplicate-work'],
    ]);
    expect(plan[2].client_payload.source).toBe('JovieInc/Jovie@abc');
  });

  it('emits nothing for an unrelated push', () => {
    expect(
      planDispatches({
        capacityBefore: '',
        capacityAfter: '',
        postmortems: [],
        after: 'abc',
      })
    ).toEqual([]);
  });
});

describe('planFromGit', () => {
  let dir;
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  const commit = (files, message) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const run = args =>
      execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
    run(['add', '-A']);
    run([
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.com',
      'commit',
      '-qm',
      message,
    ]);
    return run(['rev-parse', 'HEAD']);
  };

  it('reads a capacity move and a new postmortem from the two trees of a push', () => {
    dir = mkdtempSync(join(tmpdir(), 'doctrine-emit-'));
    execFileSync('git', ['init', '-q'], { cwd: dir });
    const before = commit(
      {
        'ops/registry/capacity.json': capacity({
          'anthropic:opus': { latest: 'claude-opus-5-5' },
        }),
        'docs/postmortems/README.md': postmortem(['ignored']),
      },
      'base'
    );
    const after = commit(
      {
        'ops/registry/capacity.json': capacity({
          'anthropic:opus': { latest: 'claude-opus-5-6' },
        }),
        'docs/postmortems/2026-12-17-x.md': postmortem(['unowned-incident']),
        'docs/postmortems/README.md': postmortem(['still-ignored']),
      },
      'move'
    );
    const plan = planFromGit(before, after, dir);
    expect(plan.map(d => d.event_type)).toEqual([
      'model-released',
      'retro-batch',
    ]);
    expect(plan[0].client_payload).toMatchObject({
      model: 'anthropic:opus',
      to: 'claude-opus-5-6',
    });
    expect(plan[1].client_payload).toMatchObject({
      classes: 'unowned-red',
      postmortems: 'docs/postmortems/2026-12-17-x.md',
    });
    expect(planFromGit(after, after, dir)).toEqual([]);
  });
});
