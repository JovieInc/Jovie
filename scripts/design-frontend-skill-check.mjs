#!/usr/bin/env node
/**
 * Frontend-skill machine checks (JOV-7759).
 *
 * The deterministic subset of Tim's frontend-skill taste contract
 * (~/.codex/skills/frontend-skill): rules a machine can decide from source,
 * so the lane loop iterates on them before a human sees the design. Taste
 * judgment stays with the visual judge and the founder.
 *
 * Diff mode (default) checks only lines added since `--diff-base`, so
 * existing debt does not block unrelated work. Added means added in the
 * working tree, staged or not, relative to the merge base: a line a hook
 * rejected before it could be committed is still checked (audit seed s04a).
 * Untracked files are named, not checked, until they are `git add`ed.
 * `--files` checks whole files.
 * A line may opt out with `frontend-skill-allow FS-00N: <reason>`.
 *
 * ICP-specific language on general pages is not a diff-line rule: audience
 * routes are exempt. That block is `scripts/invariants/icp-language/check.mjs`
 * (MKT-D16). Do not reimplement it here.
 *
 *   node scripts/design-frontend-skill-check.mjs --diff-base origin/main
 *   node scripts/design-frontend-skill-check.mjs --files a.tsx b.css
 *   node scripts/design-frontend-skill-check.mjs --marketing-css [--json]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Product UI sources; tests, stories and fixtures are evidence, not UI. */
const UI_FILE =
  /^(?:apps\/web\/(?:app|components|styles)\/|packages\/ui\/).*\.(?:tsx|jsx|css)$/;
const NOT_UI = /(?:\.test\.|\.spec\.|\.stories\.|\/__tests__\/|\/fixtures?\/)/;
const COMMENT = /^\s*(?:\/\/|\/\*|\*|\{\s*\/\*)/;
const ALLOW = /frontend-skill-allow (FS-\d{3}):\s*\S/g;
/** Lines either side of a hit that a multi-line `cn()` call can span. */
const NEARBY = 4;
/** A trailing `// ...` comment (not a URL's `://`). */
const TRAILING_COMMENT = /(^|[^:])\/\/.*$/;

/** A raw hex inside an arbitrary Tailwind colour class: `text-[#3b82f6]`. */
const ARBITRARY_HEX_CLASS =
  /\b(?:bg|text|border(?:-[xytrblse])?|fill|stroke|ring(?:-offset)?|outline|from|via|to|shadow|decoration|caret|accent|placeholder|divide)-\[(?:color:)?#[0-9a-fA-F]{3,8}\]/;
/**
 * A raw hex in a JSX inline style colour property, anywhere in the value:
 * `style={{ backgroundColor: '#ff5a1f' }}`, `boxShadow: '0 0 0 1px #fff'`.
 * `themeColor` (Next.js viewport metadata) is not a style property.
 */
const INLINE_STYLE_HEX =
  /\b(?:color|background|backgroundColor|backgroundImage|border(?:Top|Right|Bottom|Left|Block|Inline)?(?:Color)?|outline(?:Color)?|textDecorationColor|caretColor|accentColor|stopColor|floodColor|fill|stroke|boxShadow|textShadow)\s*:\s*(['"`])[^'"`]*#[0-9a-fA-F]{3,8}\b[^'"`]*\1/;

/**
 * A colour grade applied to finished UI: a filter or blend that recolours
 * what a token or component already drew. "Reshoot, don't grade" (Tim,
 * 2026-12-05): an editorial colour note is fixed at the source (the DS
 * token, the component or the Pen frame) and the screen rebuilt, never
 * corrected downstream. `saturate` is left out: the glass material uses it
 * as a surface property, not a correction.
 */
const COLOUR_GRADE =
  /(?:^|[\s'"`:!])(?:backdrop-)?(?:hue-rotate|sepia|grayscale|invert)(?:-[\w[\].%-]+)?(?=[\s'"`]|$)|\b(?:hue-rotate|sepia|grayscale|invert)\(\s*[\d.]|\bmix-blend-(?:color|hue|saturation|luminosity)\b|\bmix-blend-mode\s*:\s*['"]?(?:color|hue|saturation|luminosity)\b|\bmixBlendMode\s*:\s*['"](?:color|hue|saturation|luminosity)['"]/;
/** A colour forced over a token or component with `!important` or Tailwind's `!` modifier. */
const COLOUR_FORCE =
  /\b(?:color|background(?:-color)?|border(?:-[a-z]+)?-color|fill|stroke|outline-color|box-shadow)\s*:[^;]*!important|(?:^|[\s'"`:])!(?:text|bg|border|fill|stroke|ring|outline|shadow|from|via|to)-[\w[\]#().%/-]+|(?:^|[\s'"`:])(?:text|bg|border|fill|stroke|ring|outline|shadow|from|via|to)-[\w[\]#().%/-]+!(?=[\s'"`]|$)/;

/**
 * @typedef {{ id: string, severity: 'error' | 'warning', rule: string, test: (line: string, nearby: string, file?: string) => boolean }} Rule
 * @typedef {{ id: string, severity: string, rule: string, file: string, line: number, text: string }} Finding
 */

/**
 * Planted breaks that every check missed on 2026-12-27 (JOV-18371). `unless`
 * reads the neighbouring lines too. What paint can show is measured on the
 * rendered page instead (route-dom-painted-rules.ts).
 * @type {Array<{ id: string, rule: string, red: RegExp, unless?: RegExp, file?: RegExp }>}
 */
const LINE_RULES = [
  {
    id: 'FS-011',
    rule: 'Inter and Satoshi only; code uses the mono token',
    red: /font-family:\s*(?!var\(|inherit)["']?(?!Inter|Satoshi|ui-|system-ui|-apple|monospace)[A-Z]/i,
  },
  {
    id: 'FS-012',
    rule: 'No forced capitals; write the label in sentence case',
    red: /(['"`])(?:[^'"`]*\s)?uppercase(?:\s[^'"`]*)?\1|text-transform:\s*uppercase/,
  },
  {
    id: 'FS-013',
    rule: 'Status colours mark status beside a word or icon, never fill a block',
    red: /\bbg-(?:success|warning|error|danger|destructive)(?=[\s'"`]).*\b(?:h-(?:\d{2,}|full)|w-full)\b/,
  },
  {
    id: 'FS-014',
    rule: 'Table rows are 40px and the shared table sets it; never size a row',
    red: /<(?:TableRow|tr)\b[^>]*\b(?:min-)?h-/,
  },
  {
    id: 'FS-015',
    rule: 'One 404: render the shared not-found content, never draw another',
    red: /<(?:main|h1)\b/,
    file: /\/not-found\.tsx$/,
  },
  {
    id: 'FS-016',
    rule: 'One link. Private or public is a setting on it, never a second link',
    red: /[>'"`]\s*(?:private|secret) link\b/i,
  },
  {
    id: 'FS-017',
    rule: 'Flat: no lit inner edge',
    red: /\binset\s+0\s+-?[\d.]+px\s+[\d.]+(?:px)?\s+(?:[\d.]+(?:px)?\s+)?(?:rgba?\(255|white|#fff)/i,
  },
  {
    id: 'FS-018',
    rule: 'Headings in sentence case',
    red: /<(?:h[1-6]|\w*Heading|\w*Title)\b[^>]*>\s*(?:[A-Z][\w'’]*\s+){3,}[A-Z][\w'’]*\s*</,
  },
  {
    id: 'FS-019',
    rule: 'Services in a row use the shared stacked service chips',
    red: /rounded-full[^>]*>\s*(?:Spotify|Apple Music|YouTube(?: Music)?|Tidal|Deezer|SoundCloud|Amazon Music)\s*</,
  },
  {
    id: 'FS-020',
    rule: 'An empty state says what happens next, never only that it is empty',
    red: />\s*No [a-z ]+ yet\.?\s*</,
    unless: /<(?:Button|a|Link)\b|onClick|action=/,
  },
];

/** @type {Rule[]} */
export const RULES = [
  {
    id: 'FS-001',
    severity: 'error',
    rule: 'Product code must not introduce serif fonts',
    test: line =>
      /\bfont-serif\b/.test(line) ||
      /font-family:[^;]*(?<!sans-)\bserif\b/.test(line),
  },
  {
    id: 'FS-002',
    severity: 'error',
    rule: 'No emoji or Unicode checkmarks in UI; use a text label or the canonical icon',
    test: line => /[✓✔☑]|\p{Emoji_Presentation}/u.test(line),
  },
  {
    id: 'FS-003',
    severity: 'error',
    rule: 'Hover may change paint only: no translate, scale, offset, size, padding or border-width',
    test: line =>
      /\b(?:group-)?hover:-?(?:translate-|scale-|m[trblxy]?-|p[trblxy]?-|w-|h-|top-|left-|right-|bottom-|inset-|border-(?:[xytrbl]-)?\d)/.test(
        line
      ),
  },
  {
    id: 'FS-004',
    severity: 'error',
    rule: 'Transition only the properties that change (no transition-all)',
    test: line =>
      /\btransition-all\b/.test(line) ||
      /transition(?:-property)?:\s*all\b/.test(line),
  },
  {
    id: 'FS-005',
    severity: 'error',
    rule: 'Text below 12px is off the type scale',
    test: line =>
      /(?:\btext-\[|font-size:\s*)(?:(?:\d|1[01])(?:\.\d+)?px|0?\.(?:[0-6]\d*|7[0-4]\d*|7)rem)/.test(
        line
      ),
  },
  {
    id: 'FS-006',
    severity: 'error',
    rule: 'No hover-only affordance: a control revealed on hover must also reveal on focus',
    // The focus reveal may sit on another line of the same class list.
    test: (line, nearby) =>
      /\bopacity-0\b/.test(line) &&
      /\b(?:group-)?hover:opacity-100\b/.test(line) &&
      !/\b(?:group-)?focus(?:-visible|-within)?:opacity-100\b/.test(
        `${line}\n${nearby}`
      ),
  },
  {
    id: 'FS-007',
    severity: 'error',
    rule: 'Never hardcode a color when a semantic token exists',
    test: line =>
      ARBITRARY_HEX_CLASS.test(line) ||
      (!/^\s*--[\w-]+\s*:/.test(line) &&
        (/\b(?:color|background(?:-color)?)\s*[:=]\s*['"]?#[0-9a-fA-F]{3,8}\b/.test(
          line
        ) ||
          INLINE_STYLE_HEX.test(line))),
  },
  {
    id: 'FS-010',
    severity: 'error',
    rule: "Reshoot, don't grade: no colour filters, blends or !important colour overrides on finished UI. Fix the colour at its source (DS token, component or Pen frame) and rebuild the screen. A taste failure blocks shipping the affected output. Drafting and creative iteration can continue.",
    // A custom property is the token source itself, where a fix belongs.
    test: line =>
      !/^\s*--[\w-]+\s*:/.test(line) &&
      (COLOUR_GRADE.test(line) || COLOUR_FORCE.test(line)),
  },
  {
    id: 'FS-008',
    severity: 'warning',
    rule: 'Native <select> cannot certify a selection design; prefer the canonical select owner',
    test: line => /<select[\s>]/.test(line),
  },
  {
    id: 'FS-009',
    severity: 'error',
    rule: 'Marketing images and cards use a radius token. Square corners and raw lengths fail. Full-bleed hero start, logos, icons, and round avatars are exempt.',
    test: (line, nearby = '', file = '') => {
      const marketing =
        /apps\/web\/(?:app\/\((?:marketing|home)\)\/|components\/(?:marketing|homepage|features\/(?:home|pricing|visibility-audit)\/)|components\/organisms\/(?:AboutPage|Blog|ComparisonPage|PricingRecipe|SupportPage|VoicePage)|components\/site\/Marketing)/;
      if (!marketing.test(file)) return false;
      const bleed =
        /homepage-editorial-hero|marketing-editorial-hero-photo|marketing-hero-dock|marketing-route-hero__media|official-iphone-frame__bezel/;
      if (bleed.test(`${line}\n${nearby}`)) return false;
      if (/\brounded-none\b/.test(line)) return true;
      if (/border-radius\s*:\s*0(?:px|rem|em|%)?\b/.test(line)) return true;
      if (/rounded-\[[^\]]*?\d(?:\.\d+)?(?:px|rem|em)\b/.test(line)) {
        return true;
      }
      return (
        /border-radius\s*:\s*(?!var\()[^;{]*\d+(?:\.\d+)?(?:px|rem|em)\b/.test(
          line
        ) && !/(?:50%|100%|999px|9999px)/.test(line)
      );
    },
  },
  ...LINE_RULES.map(({ id, rule, red, unless, file: scope }) => ({
    id,
    severity: /** @type {const} */ ('error'),
    rule,
    test: (/** @type {string} */ line, nearby = '', file = '') =>
      red.test(line) &&
      !unless?.test(`${line}\n${nearby}`) &&
      (scope?.test(file) ?? true),
  })),
];

/**
 * @param {string} path
 */
export function isUiFile(path) {
  return UI_FILE.test(path) && !NOT_UI.test(path);
}

/**
 * Findings for one line of one file.
 * @param {string} file
 * @param {number} lineNumber
 * @param {string} text
 * @param {string} [nearby] surrounding source lines, for multi-line class lists
 * @returns {Finding[]}
 */
export function checkLine(file, lineNumber, text, nearby = '') {
  if (COMMENT.test(text)) return [];
  const allowed = new Set([...text.matchAll(ALLOW)].map(match => match[1]));
  const code = text.replace(TRAILING_COMMENT, '$1');
  return RULES.filter(
    rule => !allowed.has(rule.id) && rule.test(code, nearby, file)
  ).map(rule => ({
    id: rule.id,
    severity: rule.severity,
    rule: rule.rule,
    file,
    line: lineNumber,
    text: text.trim().slice(0, 200),
  }));
}

/**
 * Added lines per file from `git diff --unified=0` output.
 * @param {string} diff
 * @returns {Map<string, Array<[number, string]>>}
 */
export function addedLines(diff) {
  /** @type {Map<string, Array<[number, string]>>} */
  const files = new Map();
  /** @type {string | null} */
  let file = null;
  let next = 0;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      file = line.startsWith('+++ b/') ? line.slice(6) : null;
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      next = Number(hunk[1]);
      continue;
    }
    if (file && line.startsWith('+')) {
      const rows = files.get(file) ?? [];
      rows.push([next, line.slice(1)]);
      files.set(file, rows);
      next += 1;
    }
  }
  return files;
}

/**
 * @param {Map<string, Array<[number, string]>>} lines
 * @param {(file: string) => string[] | null} [source] the whole file's lines,
 *   so an added line is read with its unchanged neighbours
 * @returns {Finding[]}
 */
export function checkLines(lines, source = () => null) {
  /** @type {Finding[]} */
  const findings = [];
  for (const [file, rows] of lines) {
    if (!isUiFile(file)) continue;
    const whole = source(file);
    const at = new Map(rows);
    /** @param {number} n */
    const lineAt = n => (whole ? whole[n - 1] : at.get(n)) ?? '';
    for (const [lineNumber, text] of rows) {
      const nearby = [];
      for (let n = lineNumber - NEARBY; n <= lineNumber + NEARBY; n += 1)
        if (n !== lineNumber) nearby.push(lineAt(n));
      findings.push(...checkLine(file, lineNumber, text, nearby.join('\n')));
    }
  }
  return findings;
}

const DIFF_PATHS = ['apps/web', 'packages/ui'];

/**
 * @param {string[]} args
 * @returns {string}
 */
function runGit(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * Lines added since the merge base of `diffBase` and HEAD, in the working
 * tree: committed, staged and unstaged alike. Diffing `base...HEAD` read
 * commits only, so a line a pre-commit hook rejected never reached it.
 * Untracked UI files are returned by name; build output can be untracked, so
 * they are reported, not checked, until they are added.
 * @param {string} diffBase
 * @param {(args: string[]) => string} [git]
 * @returns {{ lines: Map<string, Array<[number, string]>>, untracked: string[] }}
 */
export function diffAddedLines(diffBase, git = runGit) {
  const base = git(['merge-base', diffBase, 'HEAD']).trim();
  const diff = git([
    'diff',
    '--unified=0',
    '--no-color',
    '--no-ext-diff',
    base,
    '--',
    ...DIFF_PATHS,
  ]);
  const untracked = git([
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    ...DIFF_PATHS,
  ])
    .split('\0')
    .filter(file => file && isUiFile(file));
  return { lines: addedLines(diff), untracked };
}

/**
 * @param {string} file
 * @returns {string[] | null}
 */
function readSource(file) {
  try {
    return readFileSync(file, 'utf8').split('\n');
  } catch {
    return null;
  }
}

/**
 * @param {string[]} argv
 */
function parseArgs(argv) {
  const args = {
    diffBase: 'origin/main',
    files: /** @type {string[]} */ ([]),
    json: false,
    marketingCss: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--diff-base') args.diffBase = argv[++index];
    else if (arg === '--json') args.json = true;
    else if (arg === '--marketing-css') args.marketingCss = true;
    else if (arg === '--files') args.files = argv.slice(index + 1);
    if (arg === '--files') break;
  }
  return args;
}

/**
 * @param {string[]} argv
 * @returns {Promise<number>}
 */
export async function main(argv) {
  const args = parseArgs(argv);
  if (args.marketingCss) {
    let result;
    try {
      const { auditMarketingCss } = await import(
        '../apps/web/scripts/audit-marketing-css.mjs'
      );
      result = auditMarketingCss(process.cwd());
    } catch (error) {
      process.stderr.write(
        `[frontend-skill] marketing scan failed: ${error}\n`
      );
      return 2;
    }
    if (args.json) {
      process.stdout.write(
        `${JSON.stringify({ schema: 'jovie.frontend-skill-check/v1', ...result }, null, 2)}\n`
      );
    } else {
      for (const { id, file, line, rule, text } of result.findings) {
        process.stdout.write(
          `ERROR ${id} ${file}:${line} ${rule}\n    ${text}\n`
        );
      }
      process.stdout.write(
        `[frontend-skill] ${result.findings.length} finding(s) in ${result.scannedFiles} marketing stylesheets\n`
      );
    }
    return result.findings.length > 0 ? 1 : 0;
  }
  /** @type {Map<string, Array<[number, string]>>} */
  let lines;
  /** @type {string[]} */
  let untracked = [];
  if (args.files.length > 0) {
    lines = new Map(
      args.files.map(file => [
        file,
        readFileSync(file, 'utf8')
          .split('\n')
          .map(
            (text, index) => /** @type {[number, string]} */ ([index + 1, text])
          ),
      ])
    );
  } else {
    const diff = diffAddedLines(args.diffBase);
    lines = diff.lines;
    untracked = diff.untracked;
  }
  const findings = checkLines(lines, readSource);
  const errors = findings.filter(finding => finding.severity === 'error');
  if (args.json) {
    process.stdout.write(
      `${JSON.stringify({ schema: 'jovie.frontend-skill-check/v1', findings }, null, 2)}\n`
    );
  } else {
    for (const finding of findings) {
      process.stdout.write(
        `${finding.severity === 'error' ? 'ERROR' : 'WARN '} ${finding.id} ${finding.file}:${finding.line} ${finding.rule}\n    ${finding.text}\n`
      );
    }
    if (untracked.length > 0) {
      process.stdout.write(
        `[frontend-skill] not checked until git add: ${untracked.join(', ')}\n`
      );
    }
    process.stdout.write(
      `[frontend-skill] ${errors.length} error(s), ${findings.length - errors.length} warning(s) in added UI lines\n`
    );
  }
  return errors.length > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
