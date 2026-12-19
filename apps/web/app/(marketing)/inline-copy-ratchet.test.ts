// @queue-drift-baseline {"baseline":"apps/web/tests/unit/marketing/marketing-inline-copy.baseline.json","semantic":"unreviewed"}
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  collectInlineCopyHits,
  evaluateInlineCopyRatchet,
  type InlineCopyKind,
  measureInlineCopy,
} from '../../tests/unit/marketing/marketing-inline-copy-guard';

/**
 * Blocking ratchet for inline copy in marketing route files (JOV-17661).
 * Copy, media references, offers and CTA targets belong in the data layer.
 * A route file may not gain inline copy, and a new route file starts at 0.
 * When a route family moves its copy to data, lower its baseline entry in
 * the same change.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../../../..');
const BASELINE_PATH = join(
  __dirname,
  '../../tests/unit/marketing/marketing-inline-copy.baseline.json'
);

interface InlineCopyBaseline {
  readonly armed: boolean;
  readonly files: Record<string, number>;
}

describe('marketing inline copy ratchet', () => {
  const baseline = JSON.parse(
    readFileSync(BASELINE_PATH, 'utf8')
  ) as InlineCopyBaseline;
  const measured = measureInlineCopy(REPO_ROOT);

  it('is armed', () => {
    expect(baseline.armed).toBe(true);
  });

  it('blocks new inline copy in marketing route files', () => {
    const { grown } = evaluateInlineCopyRatchet(
      measured.counts,
      baseline.files
    );
    const detail = measured.hits
      .filter(hit => grown.some(row => row.startsWith(`${hit.file}:`)))
      .map(hit => `${hit.file}:${hit.line} [${hit.kind}] ${hit.text}`)
      .join('\n');
    expect(
      grown,
      `Move this copy into apps/web/data/marketing/* (or the route's data/*Copy.ts record):\n${detail}`
    ).toEqual([]);
  });

  it('keeps the baseline in step with moved copy', () => {
    const { stale } = evaluateInlineCopyRatchet(
      measured.counts,
      baseline.files
    );
    expect(
      stale,
      'Lower these entries in marketing-inline-copy.baseline.json'
    ).toEqual([]);
  });

  it('keeps migrated route families at zero', () => {
    expect(
      Object.keys(baseline.files).filter(file =>
        file.startsWith('apps/web/app/(marketing)/pricing/')
      )
    ).toEqual([]);
  });
});

interface EvalCase {
  readonly name: string;
  readonly file: string;
  readonly source: string;
  readonly expected: readonly InlineCopyKind[];
}

const EVAL_CASES: readonly EvalCase[] = [
  {
    name: 'JSX text run',
    file: 'app/(marketing)/x/page.tsx',
    source: '<p className="text-sm">Join the list for access updates.</p>',
    expected: ['jsx-text'],
  },
  {
    name: 'multi-line JSX text',
    file: 'app/(marketing)/x/page.tsx',
    source: '<p>\n  Every number on Jovie\n  comes from one list.\n</p>',
    expected: ['jsx-text'],
  },
  {
    name: 'string literal JSX child',
    file: 'app/(marketing)/x/page.tsx',
    source: "<h2>{'Questions'}</h2>",
    expected: ['jsx-text'],
  },
  {
    name: 'copy attributes',
    file: 'app/(marketing)/x/page.tsx',
    source:
      '<Section title="Questions" aria-label="Choose your handle" alt={"Cover art"} />',
    expected: ['copy-attribute', 'copy-attribute', 'copy-attribute'],
  },
  {
    name: 'metadata properties and title argument',
    file: 'app/(marketing)/x/layout.tsx',
    source:
      "export const metadata = { title: documentTitle('Pricing'), description: 'Jovie pricing for you.', openGraph: { title: `Pricing | ${APP_NAME}` } };",
    expected: ['copy-argument', 'copy-property', 'copy-property'],
  },
  {
    name: 'data-bound copy is clean',
    file: 'app/(marketing)/x/page.tsx',
    source:
      'export const metadata = { title: documentTitle(COPY.title), description: COPY.description };\nexport default () => <Section title={COPY.title}>{COPY.body}</Section>;',
    expected: [],
  },
  {
    name: 'layout tokens, paths and identifiers are not copy',
    file: 'app/(marketing)/x/page.tsx',
    source:
      "const x = { name: 'website', title: '/pricing', text: 'summary_large_image', label: 'https://jov.ie' };\nexport default () => <div className='flex items-center gap-2' role='list' title='#top'>{' '}&nbsp;</div>;",
    expected: [],
  },
  {
    name: 'non-copy keys and attributes are ignored',
    file: 'app/(marketing)/x/page.tsx',
    source:
      "const x = { type: 'Website Page', id: 'Hero Section' };\nexport default () => <Image src='/a.png' data-testid='Hero Card' />;",
    expected: [],
  },
];

describe('marketing inline copy detector eval', () => {
  for (const evalCase of EVAL_CASES) {
    it(evalCase.name, () => {
      expect(
        collectInlineCopyHits(evalCase.source, evalCase.file).map(
          hit => hit.kind
        )
      ).toEqual(evalCase.expected);
    });
  }

  it('reports file and line for each hit', () => {
    expect(
      collectInlineCopyHits(
        "const a = 1;\nexport const metadata = { description: 'Real copy here.' };",
        'app/(marketing)/x/layout.tsx'
      )
    ).toEqual([
      {
        file: 'app/(marketing)/x/layout.tsx',
        line: 2,
        kind: 'copy-property',
        text: 'Real copy here.',
      },
    ]);
  });

  it('fails growth, an unlisted file, and a stale baseline', () => {
    expect(
      evaluateInlineCopyRatchet(
        { 'a.tsx': 3, 'new.tsx': 1, 'b.tsx': 1 },
        { 'a.tsx': 2, 'b.tsx': 2 }
      )
    ).toEqual({
      grown: ['a.tsx: 3 > 2', 'new.tsx: 1 > 0'],
      stale: ['b.tsx: 1 < 2'],
    });
  });
});
