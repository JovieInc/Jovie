import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  addedLines,
  checkLine,
  checkLines,
  diffAddedLines,
  isUiFile,
} from './design-frontend-skill-check.mjs';

const FILE = 'apps/web/components/features/chat/NewChat.tsx';
const SCRIPT = fileURLToPath(
  new URL('./design-frontend-skill-check.mjs', import.meta.url)
);

/**
 * @param {string} text
 */
const ids = text => checkLine(FILE, 1, text).map(finding => finding.id);

test('each rule fires on its deliberate-red line and passes its neighbour', () => {
  /** @type {Array<[string, string, string]>} */
  const cases = [
    [
      'FS-001',
      "className='font-serif text-lg'",
      "className='font-sans text-lg'",
    ],
    [
      'FS-001',
      'font-family: Georgia, serif;',
      'font-family: Inter, sans-serif;',
    ],
    ['FS-002', '<span>Saved ✓</span>', '<span>Saved</span>'],
    ['FS-002', '<span>Launch 🚀</span>', '<span>Launch</span>'],
    [
      'FS-003',
      "className='hover:-translate-y-0.5'",
      "className='hover:bg-surface-2'",
    ],
    [
      'FS-003',
      "className='group-hover:scale-105'",
      "className='group-hover:text-primary-token'",
    ],
    ['FS-003', "className='hover:border-2'", "className='hover:border-subtle'"],
    ['FS-004', "className='transition-all'", "className='transition-colors'"],
    ['FS-004', 'transition: all 200ms;', 'transition: opacity 150ms;'],
    ['FS-005', "className='text-[11px]'", "className='text-[12px]'"],
    [
      'FS-006',
      "className='opacity-0 group-hover:opacity-100'",
      "className='opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'",
    ],
    ['FS-007', "className='bg-[#0a0a0a]'", "className='bg-surface-1'"],
    [
      'FS-007',
      "style={{ color: '#fff' }}",
      "style={{ color: 'var(--color-text)' }}",
    ],
    ['FS-008', '<select name="plan">', '<Select name="plan">'],
    ['FS-005', 'font-size: 0.625rem;', 'font-size: 0.75rem;'],
    ['FS-011', 'font-family: Poppins, sans-serif;', 'font-family: Inter;'],
    ['FS-011', 'font-family: "Helvetica";', 'font-family: var(--font-sans);'],
    ['FS-012', "className='uppercase text-xs'", "className='text-xs'"],
    ['FS-012', 'text-transform: uppercase;', 'text-transform: none;'],
    [
      'FS-013',
      "className='bg-success h-40 w-full'",
      "className='bg-success size-2 rounded-full'",
    ],
    [
      'FS-014',
      "<TableRow className='h-12'>",
      "<TableRow className='text-app'>",
    ],
    ['FS-016', '<li>Private link</li>', '<li>Copy link</li>'],
    [
      'FS-017',
      'box-shadow: inset 0 1px 0 rgb(255 255 255 / 30%);',
      'box-shadow: 0 8px 24px rgb(0 0 0 / 40%);',
    ],
    [
      'FS-018',
      '<h2>Your Biggest Fans This Week</h2>',
      '<h2>Your biggest fans this week</h2>',
    ],
    [
      'FS-019',
      "<span className='rounded-full border'>Spotify</span>",
      '<DspChips providers={providers} />',
    ],
    ['FS-020', '<p>No releases yet.</p>', '<p>Add your first release.</p>'],
  ];
  for (const [id, red, green] of cases) {
    assert.ok(ids(red).includes(id), `${id} should fire on: ${red}`);
    assert.ok(!ids(green).includes(id), `${id} should pass: ${green}`);
  }
});

test('FS-009 requires a marketing radius token and leaves parent clipping to the ratchet', () => {
  const file = 'apps/web/components/marketing/MarketingSurfaceCard.tsx';
  const hit = (text, nearby = '') =>
    checkLine(file, 1, text, nearby).some(item => item.id === 'FS-009');
  /** @type {Array<[string, boolean]>} */
  const cases = [
    ["className='rounded-[1.1rem]'", true],
    ['border-radius: 1.45rem;', true],
    ['border-radius: 0;', true],
    ["className='rounded-none'", true],
    ["className='marketing-rounded-frame'", false],
    ["className='rounded-xl'", false],
    ['border-radius: var(--radius-xl);', false],
    ["className='rounded-[inherit]'", false],
    ["<Image className='object-cover' />", false],
  ];
  for (const [line, red] of cases) assert.equal(hit(line), red, line);
  assert.equal(hit('border-radius: 0;', '.homepage-editorial-hero {'), false);
  assert.equal(ids("className='rounded-[1.1rem]'").includes('FS-009'), false);
  assert.equal(
    hit('border-radius: 0; // frontend-skill-allow FS-009: full-bleed start'),
    false
  );
});

test('FS-015 keeps one 404, and FS-020 allows an empty line beside its action', () => {
  const at = (file, line, nearby = '') =>
    checkLine(file, 1, line, nearby).map(item => item.id);
  const page = 'apps/web/app/(dynamic)/playlists/not-found.tsx';
  assert.ok(at(page, '<h1>Lost?</h1>').includes('FS-015'));
  assert.deepEqual(at(page, '<NotFoundPageContent />'), []);
  assert.deepEqual(at(FILE, '<h1>Lost?</h1>'), []);
  assert.deepEqual(
    at(FILE, '<p>No releases yet.</p>', '<Button>Add Release</Button>'),
    []
  );
});

test('comments, legal marks, token definitions and reasoned opt-outs do not fire', () => {
  assert.deepEqual(ids('// never transition-all here (DESIGN.md)'), []);
  assert.deepEqual(ids('<div // native <select> not suitable'), []);
  assert.deepEqual(ids('<p>Jovie® and Jovie™ © 2026</p>'), []);
  assert.deepEqual(ids('  --surface-color: #0a0a0a;'), []);
  assert.deepEqual(ids("<a href='https://x.test/a'>Docs</a>"), []);
  assert.deepEqual(
    ids(
      "className='transition-all' // frontend-skill-allow FS-004: legacy keyframe host"
    ),
    []
  );
  assert.deepEqual(
    ids("className='transition-all' // frontend-skill-allow FS-004:"),
    ['FS-004']
  );
});

test('only product UI files are checked', () => {
  assert.equal(isUiFile('apps/web/components/ui/Button.tsx'), true);
  assert.equal(isUiFile('apps/web/app/globals.css'), true);
  assert.equal(isUiFile('packages/ui/src/select.tsx'), true);
  assert.equal(isUiFile('apps/web/components/ui/Button.test.tsx'), false);
  assert.equal(isUiFile('apps/web/components/ui/Button.stories.tsx'), false);
  assert.equal(isUiFile('apps/web/lib/format.ts'), false);
});

test('diff mode checks added lines only, with their new line numbers', () => {
  const diff = [
    `diff --git a/${FILE} b/${FILE}`,
    `--- a/${FILE}`,
    `+++ b/${FILE}`,
    '@@ -10,0 +11,2 @@',
    "+  <div className='transition-all'>",
    '+  <span>ok</span>',
    '@@ -40 +42 @@',
    "-  <div className='transition-all'>",
    "+  <div className='font-serif'>",
    '--- a/apps/web/lib/x.ts',
    '+++ b/apps/web/lib/x.ts',
    '@@ -1,0 +1 @@',
    "+const c = 'transition-all';",
  ].join('\n');
  const lines = addedLines(diff);
  assert.deepEqual(
    lines.get(FILE)?.map(([line]) => line),
    [11, 12, 42]
  );
  const findings = checkLines(lines);
  assert.deepEqual(
    findings.map(finding => [finding.id, finding.line]),
    [
      ['FS-004', 11],
      ['FS-001', 42],
    ]
  );
});

/**
 * @param {Array<[number, string]>} rows
 */
const added = rows => new Map([[FILE, rows]]);

test('FS-006 reads a focus reveal on another line of a multi-line class list', () => {
  const cn = [
    'className={cn(',
    "  'opacity-0 group-hover:opacity-100',",
    "  'group-focus-within:opacity-100'",
    ')}',
  ];
  const hover = /** @type {[number, string]} */ ([2, cn[1] ?? '']);
  const focus = /** @type {[number, string]} */ ([3, cn[2] ?? '']);
  // Only the hover line was added; the focus line is unchanged source.
  assert.deepEqual(
    checkLines(added([hover]), () => cn).map(finding => finding.id),
    []
  );
  // Without a focus reveal anywhere nearby, it still fires.
  const bare = cn.filter(line => !line.includes('focus'));
  assert.deepEqual(
    checkLines(added([hover]), () => bare).map(finding => finding.id),
    ['FS-006']
  );
  // Added rows alone are the fallback when the file cannot be read.
  assert.deepEqual(
    checkLines(added([hover, focus])).map(finding => finding.id),
    []
  );
});

test('FS-007 flags raw hex in arbitrary Tailwind classes and inline styles', () => {
  for (const line of [
    "<p className='text-[#3b82f6]'>",
    "<p className='mt-2 decoration-[#3b82f6] underline'>",
    "<p className='border-t-[#3b82f6]'>",
    "<p className='bg-[color:#3b82f6]'>",
    "<p style={{ color: '#ff5a1f' }}>",
    "<p style={{ backgroundColor: '#ff5a1f' }}>",
    "<p style={{ borderColor: '#ff5a1f' }}>",
    "<p style={{ boxShadow: '0 0 0 1px #ff5a1f' }}>",
    '<p style={{ background: `linear-gradient(#ff5a1f, transparent)` }}>',
  ])
    assert.deepEqual(ids(line), ['FS-007'], line);
  for (const line of [
    "<p className='text-primary-token'>",
    "<p style={{ color: 'var(--color-text-primary-token)' }}>",
    "<svg fill='#ff5a1f' />",
    "  themeColor: '#000000',",
    "<a href='/docs#section'>",
  ])
    assert.deepEqual(ids(line), [], line);
});

test('diff mode reads the working tree from the merge base, not commits only', () => {
  /** @type {string[][]} */
  const calls = [];
  const fake = (/** @type {string[]} */ args) => {
    calls.push(args);
    if (args[0] === 'merge-base') return 'abc123\n';
    if (args[0] === 'ls-files')
      return [
        'apps/web/app/(marketing)/new/page.tsx',
        'apps/web/app/(marketing)/new/page.test.tsx',
        'apps/web/lib/x.ts',
        '',
      ].join('\0');
    return [
      `+++ b/${FILE}`,
      '@@ -1,0 +1 @@',
      "+<p className='text-[#3b82f6]'>",
    ].join('\n');
  };
  const { lines, untracked } = diffAddedLines('origin/main', fake);
  assert.deepEqual(calls[0], ['merge-base', 'origin/main', 'HEAD']);
  const diffCall = calls.find(args => args[0] === 'diff');
  assert.ok(diffCall?.includes('abc123'));
  assert.ok(!diffCall?.some(arg => arg.includes('...')));
  assert.deepEqual(lines.get(FILE), [[1, "<p className='text-[#3b82f6]'>"]]);
  assert.deepEqual(untracked, ['apps/web/app/(marketing)/new/page.tsx']);
});

test('seed s04a: uncommitted raw hex in a TSX page is an error', () => {
  const root = mkdtempSync(join(tmpdir(), 'frontend-skill-'));
  const git = (/** @type {string[]} */ args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.email=t@example.test',
        '-c',
        'user.name=t',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=',
        ...args,
      ],
      { cwd: root, encoding: 'utf8' }
    );
  const page = 'apps/web/app/(marketing)/integrations/page.tsx';
  const write = (/** @type {string} */ text) => {
    mkdirSync(join(root, dirname(page)), { recursive: true });
    writeFileSync(join(root, page), text);
  };
  try {
    git(['init', '-q', '-b', 'main']);
    write("<p className='text-secondary'>Integrations</p>\n");
    git(['add', '.']);
    git(['commit', '-q', '-m', 'base']);
    git(['checkout', '-q', '-b', 'work']);
    const findings = () =>
      checkLines(diffAddedLines('main', git).lines).map(finding => [
        finding.id,
        finding.file,
        finding.line,
      ]);
    assert.deepEqual(findings(), []);
    write(
      "<p className='text-[#3b82f6]'>Integrations</p>\n<p style={{ color: '#ff5a1f' }}>Seed</p>\n"
    );
    const expected = [
      ['FS-007', page, 1],
      ['FS-007', page, 2],
    ];
    assert.deepEqual(findings(), expected, 'unstaged');
    git(['add', page]);
    assert.deepEqual(findings(), expected, 'staged');
    writeFileSync(join(root, 'apps/web/app/(marketing)/New.tsx'), '<p />\n');
    const cli = spawnSync(process.execPath, [SCRIPT, '--diff-base', 'main'], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(cli.status, 1, cli.stderr);
    assert.match(cli.stdout, /ERROR FS-007 apps\/web\/app\/\(marketing\)/);
    assert.match(
      cli.stdout,
      /not checked until git add: apps\/web\/app\/\(marketing\)\/New\.tsx/
    );
    assert.match(cli.stdout, /2 error\(s\), 0 warning\(s\)/);
    write("<p className='text-secondary'>Integrations</p>\n");
    assert.deepEqual(findings(), [], 'reverted');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Eval case (Tim, 2026-12-05, "reshoot, don't grade"): an editorial colour
// note fixed downstream by grading the finished screen is a failure in its
// own right. The fix belongs in the DS token, component or Pen frame.
test('FS-010 flags colour grades and forced colour overrides on finished UI', () => {
  for (const line of [
    "<img className='grayscale opacity-60' />",
    "<div className='hue-rotate-15 bg-surface-1'>",
    "<div style={{ filter: 'hue-rotate(40deg)' }}>",
    '  filter: sepia(0.4) brightness(0.9);',
    '  mix-blend-mode: color;',
    "<div className='mix-blend-hue'>",
    '  color: var(--accent-ion) !important;',
    "<p className='!text-white'>",
    "<p className='text-white!'>",
  ])
    assert.deepEqual(ids(line), ['FS-010'], line);
  for (const line of [
    "<p className='text-primary-token'>",
    "<div className='backdrop-blur-xl backdrop-saturate-150'>",
    '  --hero-grade: grayscale(1);',
    "<div className='mix-blend-multiply'>",
    "<p className='!mt-2'>",
    'const inverted = invert(x);',
    "<div className='grayscale'> {/* frontend-skill-allow FS-010: partner logo wall */}",
  ])
    assert.deepEqual(ids(line), [], line);
});

test('marketing CSS audit rejects small type and hard footer rules, then passes their fixes', () => {
  const root = mkdtempSync(join(tmpdir(), 'frontend-skill-marketing-'));
  const footer = 'apps/web/components/site/MarketingFooter.css';
  const pricing = 'apps/web/components/features/pricing/Labels.css';
  const write = (file, source) => {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  };
  const audit = () =>
    spawnSync(process.execPath, [SCRIPT, '--marketing-css', '--json'], {
      cwd: root,
      encoding: 'utf8',
    });
  try {
    const empty = audit();
    assert.equal(empty.status, 2);
    assert.equal(empty.stdout, '');
    assert.match(empty.stderr, /No marketing stylesheets found/);
    write(pricing, '.amount {');
    const malformed = audit();
    assert.equal(malformed.status, 2);
    assert.equal(malformed.stdout, '');
    assert.match(malformed.stderr, /Unclosed block/);

    write(
      footer,
      `.marketing-footer-premium {
  --mf-fade-rule: linear-gradient(to right, transparent, var(--mf-hairline), black);
  border-top: var(--space-px) solid var(--mf-hairline);
}
@media (width < 480px) {
  .marketing-footer-premium .mf-baseband { border-block-start: solid 1px currentColor; }
}`
    );
    write(
      pricing,
      `.amount {
  font-size: 11.99px;
  font-size: .6875rem;
  font: 500
    .7rem/1 var(--font-sans);
}`
    );
    write(
      'apps/web/components/features/chat/Labels.css',
      '.amount {font-size: 10px}'
    );
    const red = audit();
    assert.equal(red.status, 1, red.stderr);
    const report = JSON.parse(red.stdout);
    assert.equal(report.scannedFiles, 2);
    assert.deepEqual(
      report.findings.map(({ id, file, line }) => [id, file, line]),
      [
        ['ASR-005', pricing, 2],
        ['ASR-005', pricing, 3],
        ['ASR-005', pricing, 4],
        ['ASR-051', footer, 2],
        ['ASR-051', footer, 3],
        ['ASR-051', footer, 6],
      ]
    );

    write(
      footer,
      `.marketing-footer-premium {
  --mf-fade-rule: linear-gradient(to right, transparent, var(--mf-hairline), transparent);
  border-top: var(--space-px) solid transparent;
  border-image: var(--mf-fade-rule) 1;
}
.marketing-footer-premium .mf-baseband {
  border-block-start: 1px solid var(--mf-hairline);
  border-image: linear-gradient(90deg, transparent 5%, var(--mf-hairline), transparent 95%) 1;
}
.marketing-footer-premium .mf-link, .selection-card { border-top: 1px solid currentColor; }`
    );
    write(
      pricing,
      `.amount {
  /* font-size: 1px */
  font-size: 12px;
  font-size: .75rem;
  font-size: var(--text-xs);
  font: 500 80% / 11px var(--font-sans);
  font: 500 .75rem/1 var(--font-sans);
}`
    );
    const green = audit();
    assert.equal(green.status, 0, green.stderr);
    assert.deepEqual(JSON.parse(green.stdout), {
      schema: 'jovie.frontend-skill-check/v1',
      scannedFiles: 2,
      findings: [],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
