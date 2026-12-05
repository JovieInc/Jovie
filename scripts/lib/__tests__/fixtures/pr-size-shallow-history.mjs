import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from '../../child-process.mjs';

const IDENTITY = 'ci <ci@example.com> 1700000000 +0000';
const data = text => `data ${Buffer.byteLength(text)}\n${text}\n`;
const add = (path, contents) => `M 100644 inline ${path}\n${data(contents)}`;
const textFile = message => add(`${message}.txt`, `${message}\n`);

function commit(ref, mark, parent, message, changes) {
  return [
    `commit refs/heads/${ref}\nmark :${mark}\n`,
    `author ${IDENTITY}\ncommitter ${IDENTITY}\n`,
    data(`${message}\n`),
    parent ? `from :${parent}\n` : '',
    ...changes,
    '\n',
  ].join('');
}

/**
 * Preserve each fixture's real main, feature and unrelated histories in one
 * Git import. The orphan keeps main's files without inheriting a parent.
 * @param {{ path: string, contents: string }[]} policyFiles
 * @param {number} mainCommits
 */
export function prSizeShallowHistoryInput(policyFiles, mainCommits) {
  const rootFiles = [
    ...policyFiles.map(file => add(file.path, file.contents)),
    textFile('root'),
  ];
  const history = [
    commit('main', 1, 0, 'root', rootFiles),
    commit('feature', 2, 1, 'feature', [textFile('feature')]),
    commit('main', 3, 1, 'historical-only', [textFile('historical-only')]),
    commit('main', 4, 3, 'remove historical file', ['D historical-only.txt\n']),
  ];
  const mainFiles = [...rootFiles];
  for (let index = 0; index < mainCommits; index++) {
    const file = textFile(`main-${index}`);
    mainFiles.push(file);
    history.push(commit('main', index + 5, index + 4, `main-${index}`, [file]));
  }
  const base = mainCommits + 4;
  const unrelated = base + 1;
  history.push(
    commit('unrelated', unrelated, 0, 'unrelated', [
      ...mainFiles,
      textFile('unrelated'),
    ])
  );
  // root, feature, historical-only, main tip and the independent orphan tip.
  for (const mark of [1, 2, 3, base, unrelated]) {
    history.push(`get-mark :${mark}\n`);
  }
  history.push('done\n');
  return history.join('');
}

/** @param {string} source @param {string[]} policyFiles @param {number} mainCommits */
export function importPrSizeShallowHistory(source, policyFiles, mainCommits) {
  return execFileSync('git', ['fast-import', '--quiet', '--done'], {
    cwd: source,
    input: prSizeShallowHistoryInput(
      policyFiles.map(file => ({
        path: `scripts/lib/${file}`,
        contents: readFileSync(join(source, 'scripts/lib', file), 'utf8'),
      })),
      mainCommits
    ),
    encoding: 'utf8',
  })
    .trim()
    .split('\n');
}
