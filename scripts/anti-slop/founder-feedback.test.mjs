import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { capture, matchRule, suggestTier } from './capture.mjs';
import {
  CITATION_BASELINE_PATH,
  checkCitations,
  citationsInText,
  FEEDBACK_ROOT,
  founderSourceErrors,
  ledgerContentHash,
  readLedger,
  tierError,
} from './founder-feedback.mjs';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function fixtureRoot(css) {
  const root = mkdtempSync(join(tmpdir(), 'founder-feedback-'));
  roots.push(root);
  mkdirSync(join(root, 'docs/design-system'), { recursive: true });
  mkdirSync(join(root, 'apps/web/components/marketing'), { recursive: true });
  writeFileSync(join(root, 'DESIGN.md'), '# design\n');
  writeFileSync(
    join(root, 'docs/design-system/design-learning-ledger.jsonl'),
    ''
  );
  writeFileSync(
    join(root, 'docs/design-system/anti-slop-rules.json'),
    JSON.stringify({
      tierValues: ['principle', 'guardrail', 'lint', 'invariant'],
      rules: [
        {
          id: 'ASR-049',
          title: 'No grid lines on marketing',
          statement: 'Marketing surfaces draw no grid patterns.',
          source: { quote: 'no grid lines ever. no literal shit' },
        },
      ],
    })
  );
  writeFileSync(join(root, 'apps/web/components/marketing/a.css'), css);
  return root;
}
const registry = root =>
  JSON.parse(
    readFileSync(join(root, 'docs/design-system/anti-slop-rules.json'), 'utf8')
  );

describe('founder note harvest', () => {
  it('reads a wrapped comment with chained quotes in both citation forms', () => {
    const css = `/* A rule (Tim, 2026-11-28: "fade to
   * the abuss... smooth suble always"; "no grid lines ever"). */
// Tim (2026-11-29): "keep the hero quiet please"
/* (Tim 2026-11-29: truthful screenshots) has no quote and is skipped */`;
    const notes = citationsInText(css, 'x.css');
    assert.deepEqual(
      notes.map(n => [n.line, n.date, n.quote]),
      [
        [1, '2026-11-28', 'fade to the abuss... smooth suble always'],
        [1, '2026-11-28', 'no grid lines ever'],
        [3, '2026-11-29', 'keep the hero quiet please'],
      ]
    );
  });
});

describe('capture ratchet: failing before, passing after', () => {
  it('captures a contrary note without corroborating its lexical match', () => {
    const root = fixtureRoot('');
    const note = {
      quote: 'always draw grid lines on marketing',
      ref: 'source revision',
    };
    const reg = registry(root);
    assert.equal(matchRule(reg, note.quote).id, 'ASR-049');
    assert.equal(
      capture({ ...note, candidate: true }, root).outcome,
      'captured'
    );
    assert.deepEqual(registry(root), reg);
    assert.equal(
      capture({ ...note, candidate: true }, root).outcome,
      'already-captured'
    );
    assert.equal(readLedger(root).length, 1);
    assert.equal(readLedger(root)[0].authority, 'candidate');
  });

  it('keeps distinct same-day notes with the same six-word key', () => {
    const root = fixtureRoot('');
    const note = {
      quote: 'Put the profile name below each record cover on mobile',
      ref: 'revision A',
      candidate: true,
    };
    const first = capture(note, root);
    const edited = {
      ...note,
      quote: `${note.quote} only when space permits`,
      ref: 'revision B',
    };
    const second = capture(edited, root);
    assert.notEqual(first.id, second.id);
    assert.equal(capture(edited, root).id, second.id);
    assert.equal(readLedger(root).length, 2);
  });

  it('fails on an uncaptured note and passes once it is captured', () => {
    const root = fixtureRoot(
      '/* (Tim, 2026-12-05: "never more than one color per section") */\n'
    );
    const before = checkCitations(registry(root), root);
    assert.equal(before.length, 1);
    assert.match(before[0], /never more than one color per section/u);
    assert.match(before[0], /capture\.mjs add/u);

    const result = capture(
      {
        quote: 'never more than one color per section',
        ref: 'apps/web/components/marketing/a.css',
        date: '2026-12-05',
      },
      root,
      '2026-12-05T06:00:00.000Z'
    );
    assert.equal(result.outcome, 'captured');
    assert.deepEqual(checkCitations(registry(root), root), []);
    const [row] = readLedger(root);
    assert.equal(row.stage, 'captured');
    assert.equal(row.authority, 'founder-global');
    assert.equal(row.contentHash, ledgerContentHash(row));
  });

  it('corroborates a restated rule once instead of adding a duplicate', () => {
    const root = fixtureRoot('/* (Tim, 2026-11-28: "no grid lines ever") */\n');
    assert.deepEqual(checkCitations(registry(root), root), []);
    const note = {
      quote: 'No grid lines, ever!',
      ref: 'chat',
      date: '2026-12-05',
    };
    assert.equal(capture(note, root).outcome, 'corroborated');
    assert.equal(capture(note, root).outcome, 'already-captured');
    assert.equal(registry(root).rules[0].source.quotes.length, 1);
    assert.deepEqual(readLedger(root), []);
  });

  it('flags a stale baseline entry so the baseline only shrinks', () => {
    const root = fixtureRoot('/* nothing quoted */\n');
    mkdirSync(join(root, 'scripts/anti-slop'), { recursive: true });
    writeFileSync(
      join(root, CITATION_BASELINE_PATH),
      JSON.stringify({ uncaptured: [{ file: 'gone.css', key: 'old note' }] })
    );
    assert.match(checkCitations(registry(root), root)[0], /shrink only/u);
  });
});

describe('registry tiers and origin quotes', () => {
  const reg = { tierValues: ['principle', 'guardrail', 'lint', 'invariant'] };
  it('keeps tier consistent with how the check runs', () => {
    assert.equal(tierError(reg, 'principle', { kind: 'human' }), null);
    assert.equal(tierError(reg, 'guardrail', { kind: 'vision' }), null);
    assert.equal(
      tierError(reg, 'lint', { kind: 'static', check: 'a.mjs' }),
      null
    );
    assert.equal(
      tierError(reg, 'invariant', { kind: 'static', check: 'e2e/x.spec.ts' }),
      null
    );
    assert.match(tierError(reg, 'lint', { kind: 'human' }), /does not match/u);
    assert.match(
      tierError(reg, 'invariant', { kind: 'static', check: 'a.mjs' }),
      /rendered/u
    );
    assert.match(
      tierError(reg, undefined, { kind: 'static' }),
      /tier must be/u
    );
  });
  it('requires the founder quote on new rules', () => {
    assert.deepEqual(
      founderSourceErrors({ id: 'ASR-048', source: {} }, 'ASR-048'),
      []
    );
    assert.equal(
      founderSourceErrors({ id: 'ASR-053', source: {} }, 'ASR-053').length,
      1
    );
    assert.equal(
      founderSourceErrors(
        {
          id: 'ASR-053',
          source: { quote: 'ok words', quotes: [{ quote: 'x' }] },
        },
        'ASR-053'
      ).length,
      1
    );
  });
});

describe('classification helpers', () => {
  it('suggests a tier from the words used', () => {
    assert.equal(suggestTier('h1 max 2 lines on mobile'), 'invariant');
    assert.equal(suggestTier('never use orange'), 'lint');
    assert.equal(suggestTier('make it feel premium'), 'guardrail');
    assert.equal(suggestTier('lead with the fan release page'), 'principle');
  });
  it('matches only on real overlap', () => {
    const reg = {
      rules: [
        {
          id: 'ASR-1',
          title: 'No grid lines',
          statement: 'No grid lines on marketing, ever.',
          source: {},
        },
      ],
    };
    reg.rules.push({
      id: 'ASR-2',
      title: 'Rounded cards',
      statement: 'Marketing cards are rounded.',
      source: {},
    });
    assert.equal(matchRule(reg, 'no grid lines ever')?.id, 'ASR-1');
    assert.equal(matchRule(reg, 'make the lines softer'), null);
  });
  it('does not match on words most rules share (brand note vs ASR-019)', () => {
    const reg = JSON.parse(
      readFileSync(
        join(FEEDBACK_ROOT, 'docs/design-system/anti-slop-rules.json'),
        'utf8'
      )
    );
    const brandNote = 'Jovie not JOVIE not jovie. hard rule';
    assert.equal(matchRule(reg, brandNote)?.id, 'ASR-036');
    // ASR-056 records this exact note as its source quote, so drop both owners.
    reg.rules = reg.rules.filter(
      rule => rule.id !== 'ASR-036' && rule.id !== 'ASR-056'
    );
    assert.equal(matchRule(reg, brandNote), null);
    assert.equal(
      matchRule(reg, 'no grid lines ever. no literal shit')?.id,
      'ASR-049'
    );
  });
  it('hashes ledger rows exactly like learning-ledger.ts', () => {
    for (const row of readLedger(FEEDBACK_ROOT))
      assert.equal(ledgerContentHash(row), row.contentHash, row.entryId);
  });
});
