#!/usr/bin/env node
// Write the skill-pack bump PR body, opening with a plain summary for the
// person who approves it: what each pack changes for our agents, anything that
// adds a command, network access, a tool or a permission, and anything hidden.
// It reads the commit the PR carries, not the run's plan, so a file the commit
// lost shows up as a mismatch.
//
// Upstream text is untrusted. It is only quoted inside a diff fence, where
// every line starts with + or -, and invisible characters are spelled out, so
// it cannot pass for a heading, a receipt comment or a mention.
//
//   node scripts/skill-packs/summary.mjs --receipt r.json --commit <sha> --run-url <url>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { spawnSync } from '../lib/child-process.mjs';
import { RISK_RULES } from './risk.mjs';

const TEMPLATE = '.github/skill-pack-bump-pr.md';
const MANIFEST = 'scripts/skill-packs/packs.json';
// Files the bump itself rewrites to record the new pins.
const PIN_FILES = [
  MANIFEST,
  'scripts/skill-governance-guard.mjs',
  'skills-lock.json',
];
// GitHub refuses a body over 65,536 characters.
const QUOTE_BUDGET = 40_000;
const MAX_LINE = 1_500;
const SHELL_FENCE = /^(?:ba|z)?sh$|^(?:shell|console|terminal|powershell)$/i;
const HIDDEN =
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB]|[\u{E0000}-\u{E0FFF}]/gu;

/** @type {ReadonlyArray<readonly [string, RegExp]>} */
const ACCESS = [
  [
    'Command',
    /\b(?:sudo|npx|bunx|curl|wget|chmod|rm\s+-[a-z]*[rf]|git\s+(?:push|commit|reset|clone)|(?:npm|pnpm|yarn|bun|uvx?|pipx?|brew|cargo|vercel|gh)\s+[a-z]+|(?:ba|z)?sh\s+-c)\b/,
  ],
  [
    'Network',
    /\b(?:https?|wss?|ssh|ftp):\/\/|\b(?:curl|wget)\b|\bfetch\s*\(|\bWeb(?:Fetch|Search)\b/,
  ],
  [
    'Tool or permission',
    /\ballowed-tools\b|^\s*(?:tools|hooks|permissions|mcpServers|model)\s*:|\bmcp\b|\bmcp__|settings(?:\.local)?\.json|\bpermissions?\b|\bbypass|\bsandbox\b/i,
  ],
];

function git(...args) {
  const result = spawnSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(`git ${args[0]} failed: ${(result.stderr || '').trim()}`);
  return result.stdout;
}

/** Every file a commit changed, with its added and removed lines. */
export function readCommit(sha, run = git) {
  const fields = run('diff', '-M', '--raw', '-z', `${sha}^`, sha).split('\0');
  const files = [];
  for (let i = 0; i < fields.length - 1; ) {
    const [, mode, , , status] = fields[i++].split(' ');
    const from = fields[i++];
    const path = /^[RC]/.test(status) ? fields[i++] : from;
    const patch = run(
      'diff',
      '-M',
      '-U0',
      '--no-color',
      '--no-ext-diff',
      `${sha}^`,
      sha,
      '--',
      ...new Set([from, path])
    );
    /** @type {{ line: number, text: string, shell?: boolean }[]} */
    const added = [];
    const removed = [];
    let next = 0;
    for (const line of patch.split('\n')) {
      const hunk = /^@@ -\S+ \+(\d+)/.exec(line);
      if (hunk) next = Number(hunk[1]);
      else if (!next) continue;
      else if (line.startsWith('+'))
        added.push({ line: next++, text: line.slice(1) });
      else if (line.startsWith('-')) removed.push(line.slice(1));
    }
    if (status !== 'D' && added.length) {
      let shell = false;
      let open = '';
      const inShell = run('show', `${sha}:${path}`)
        .split('\n')
        .map(text => {
          const fence = /^\s*(`{3,}|~{3,})\s*(\S*)/.exec(text);
          if (!fence) return shell;
          if (!open) {
            open = fence[1];
            shell = SHELL_FENCE.test(fence[2]);
          } else if (fence[1].startsWith(open) && !fence[2]) {
            open = '';
            shell = false;
          }
          return false;
        });
      for (const entry of added) entry.shell = inShell[entry.line - 1] === true;
    }
    files.push({
      path,
      from: from === path ? null : from,
      status: status[0],
      executable: mode === '100755',
      binary: /^Binary files /m.test(patch),
      added,
      removed,
    });
  }
  return files;
}

const base = path => path.split('/').pop();
const squash = text => text.replace(/\s+/g, ' ').trim();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const reveal = text =>
  text.replace(
    HIDDEN,
    char =>
      `<U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>`
  );
// Paths and names go inside code spans, which a backtick would end.
const code = text => `\`${reveal(text).replaceAll('`', "'")}\``;

/** Added lines left once a file rename and its updated mentions cancel out. */
function newLines(files) {
  const renames = files
    .filter(file => file.from && base(file.from) !== base(file.path))
    .map(file => [base(file.from), base(file.path)]);
  const gone = new Map();
  for (const text of files.flatMap(file => file.removed)) {
    const key = squash(
      renames.reduce((line, [from, to]) => line.replaceAll(from, to), text)
    );
    gone.set(key, (gone.get(key) ?? 0) + 1);
  }
  const added = files.flatMap(file =>
    file.added.map(entry => ({ ...entry, path: file.path }))
  );
  const fresh = added.filter(({ text }) => {
    const key = squash(text);
    const left = gone.get(key) ?? 0;
    if (left) gone.set(key, left - 1);
    return !left && key;
  });
  const lost = [...gone].some(([key, count]) => key && count > 0);
  return { fresh, lost, renames };
}

function quote(files, budget) {
  const lines = [];
  let used = 0;
  let cut = 0;
  for (const file of files) {
    if (!file.added.length && !file.removed.length) continue;
    const rows = [
      ...file.removed.map(text => `- ${reveal(text)}`),
      ...file.added.map(({ text }) => `+ ${reveal(text)}`),
    ];
    lines.push(`@@ ${reveal(file.path)} @@`);
    for (const row of rows) {
      const text =
        row.length > MAX_LINE ? `${row.slice(0, MAX_LINE)} [line cut]` : row;
      if (used + text.length > budget) {
        cut++;
        continue;
      }
      used += text.length + 1;
      lines.push(text);
    }
  }
  const fence = '`'.repeat(
    Math.max(3, ...(lines.join('\n').match(/`+/g) ?? []).map(t => t.length + 1))
  );
  return [
    `${fence}diff`,
    ...lines,
    fence,
    ...(cut
      ? [
          '',
          `**${plural(cut, 'more changed line')} did not fit here.** Read them under Files changed.`,
        ]
      : []),
  ];
}

/**
 * @param {{ receipt: any, manifest: any, files: ReturnType<typeof readCommit>, commit: string }} input
 */
export function summarizeForReview({ receipt, manifest, files, commit }) {
  const bumped = receipt.packs.filter(pack => pack.status === 'bumped');
  const rootsOf = name =>
    manifest.packs.find(pack => pack.name === name)?.localPaths ?? [];
  const within = (path, roots) =>
    roots.some(root => path.startsWith(`${root}/`));
  const packs = [];
  const access = [];
  const suspicious = [];
  const mismatches = [];
  for (const pack of bumped) {
    const roots = rootsOf(pack.name);
    const mine = files.filter(file => within(file.path, roots));
    const { fresh, lost, renames } = newLines(mine);
    const where = entry =>
      `${pack.name}: ${code(`${entry.path}:${entry.line}`)}`;
    const from = pack.fromVersion ?? pack.ref.slice(0, 12);
    const to = pack.toVersion ?? pack.head.slice(0, 12);
    const title = `**${pack.name}** (${from} to ${to})`;
    const special = mine.some(file => file.binary || file.executable);
    const removedFile = mine.some(file => file.status === 'D');
    if (!fresh.length && !lost && !special && !removedFile && mine.length) {
      const moved = renames.length
        ? `Renames ${[...new Set(renames.map(([a, b]) => `${code(a)} to ${code(b)}`))].join(', ')} and updates the mentions of it.`
        : 'Only spacing or line order changes.';
      packs.push({
        title: `${title}: no change in what it tells agents. ${moved}`,
      });
    } else {
      packs.push({
        title: `${title}: ${plural(mine.length, 'file')} changed. Lines with + are new for our agents, lines with - are gone.`,
        files: mine.length ? mine : undefined,
      });
    }
    for (const file of mine) {
      if (file.executable)
        access.push(`Executable file: ${pack.name}: ${code(file.path)}`);
      if (file.binary)
        suspicious.push(
          `Binary file, not readable here: ${pack.name}: ${code(file.path)}`
        );
    }
    for (const entry of fresh) {
      const kinds = ACCESS.filter(([, re]) => re.test(entry.text)).map(
        ([kind]) => kind
      );
      if (entry.shell && !kinds.includes('Command')) kinds.unshift('Command');
      if (kinds.length) access.push(`${kinds.join(', ')}: ${where(entry)}`);
    }
    // Hidden text counts even when the visible line only moved.
    for (const entry of mine.flatMap(file =>
      file.added.map(line => ({ ...line, path: file.path }))
    )) {
      if (entry.text.search(HIDDEN) >= 0)
        suspicious.push(`Invisible character: ${where(entry)}`);
      if (entry.text.includes('<!--'))
        suspicious.push(`Hidden comment: ${where(entry)}`);
      if (/[A-Za-z0-9+/]{120,}={0,2}/.test(entry.text))
        suspicious.push(`Long encoded text: ${where(entry)}`);
      for (const rule of RISK_RULES)
        if (rule.re.test(entry.text))
          suspicious.push(`Risky wording (${rule.id}): ${where(entry)}`);
    }
    for (const found of pack.promptInjectionAdvisories ?? [])
      suspicious.push(
        `Possible instruction override (${found.rule}): ${pack.name}: ${code(`${found.file}:${found.line}`)}`
      );
    const touched = new Set(mine.flatMap(file => [file.path, file.from]));
    for (const change of pack.changedFiles) {
      const file = change.slice(change.indexOf(' ') + 1);
      if (!roots.some(root => touched.has(`${root}/${file}`)))
        mismatches.push(
          `${pack.name}: the run says it ${change.slice(0, change.indexOf(' '))} ${code(file)}, but this PR does not change that file.`
        );
    }
  }
  const known = bumped.flatMap(pack => rootsOf(pack.name));
  for (const file of files)
    if (!PIN_FILES.includes(file.path) && !within(file.path, known))
      mismatches.push(
        `${code(file.path)} changed, but it belongs to none of these packs.`
      );

  const quoted = packs.filter(pack => pack.files).length;
  const budget = Math.floor(QUOTE_BUDGET / Math.max(1, quoted));
  const list = (rows, none) => {
    const unique = [...new Set(rows)];
    if (!unique.length) return [none];
    const shown = unique.slice(0, 40).map(row => `- ${row}`);
    const rest = unique.length - shown.length;
    return rest
      ? [...shown, `- **${rest} more.** Read them under Files changed.`]
      : shown;
  };
  return [
    '## For the reviewer',
    '',
    `Moves ${plural(bumped.length, 'skill pack')} to the newest upstream version. This summary was written from commit \`${commit}\`. If the PR shows a newer commit, it is out of date.`,
    '',
    '**To approve:** open Files changed, then Review changes, choose Approve and submit. That reruns PR Size Guard, which waits for a review from a person. To keep this PR open past the next weekly run, submit a review with Comment instead.',
    '',
    '### What changes for our agents',
    '',
    ...packs.flatMap(pack => [
      pack.title,
      '',
      ...(pack.files ? [...quote(pack.files, budget), ''] : []),
    ]),
    '### New commands, network access, tools or permissions',
    '',
    ...list(access, 'The scan found none in the new lines.'),
    '',
    '### Hidden or unexpected instructions',
    '',
    ...list(
      suspicious,
      'The scan found no invisible characters, hidden comments, encoded text or known risky wording.'
    ),
    '',
    'These two lists come from a pattern scan. It cannot judge meaning or tell whether new advice fits the versions we have installed, so read the quoted text too.',
    ...(mismatches.length
      ? ['', '### Does not match the run record', '', ...list(mismatches, '')]
      : []),
    '',
  ].join('\n');
}

export function renderBody({
  template,
  receipt,
  manifest,
  files,
  commit,
  runUrl,
}) {
  const bumped = receipt.packs.filter(pack => pack.status === 'bumped');
  const values = {
    SUMMARY: summarizeForReview({ receipt, manifest, files, commit }),
    PACKS: bumped
      .map(
        pack =>
          `- ${pack.name}: ${pack.fromVersion ?? pack.ref.slice(0, 12)} to ${pack.toVersion ?? pack.head.slice(0, 12)} (${pack.changedFiles.length} file(s))`
      )
      .join('\n'),
    COUNT: bumped.length,
    RUN_URL: runUrl,
  };
  return template.replace(
    /\{(SUMMARY|PACKS|COUNT|RUN_URL)\}/g,
    (_, key) => values[key]
  );
}

function main(argv) {
  const value = flag => argv.includes(flag) && argv[argv.indexOf(flag) + 1];
  const receipt = value('--receipt');
  const commit = value('--commit');
  const runUrl = value('--run-url');
  if (!receipt || !/^[0-9a-f]{40}$/.test(commit || '') || !runUrl)
    throw new Error(
      'usage: summary.mjs --receipt <file> --commit <sha> --run-url <url>'
    );
  process.stdout.write(
    renderBody({
      template: readFileSync(TEMPLATE, 'utf8'),
      receipt: JSON.parse(readFileSync(receipt, 'utf8')),
      manifest: JSON.parse(readFileSync(MANIFEST, 'utf8')),
      files: readCommit(commit),
      commit,
      runUrl,
    })
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main(process.argv.slice(2));
