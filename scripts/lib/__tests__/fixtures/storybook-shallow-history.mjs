const IDENTITY = 'Storybook Shallow Test <storybook-shallow@example.invalid>';
const FIXTURE_EPOCH = 1_700_000_000;

const data = text => `data ${Buffer.byteLength(text)}\n${text}\n`;

function commit({
  ref = 'main',
  mark,
  parent = mark - 1,
  file,
  contents,
  message,
}) {
  const identity = `${IDENTITY} ${FIXTURE_EPOCH + mark} +0000`;
  return [
    `commit refs/heads/${ref}\nmark :${mark}\n`,
    `author ${identity}\ncommitter ${identity}\n`,
    data(`${message}\n`),
    parent ? `from :${parent}\n` : '',
    `M 100644 inline ${file}\n`,
    data(contents),
    '\n',
  ].join('');
}

/** Same real history as the shallow-fetch fixture, batched into one Git process. */
export function storybookShallowHistoryInput() {
  const history = [
    commit({
      mark: 1,
      file: 'apps/web/components/Button.tsx',
      contents: 'export const Button = 1;\n',
      message: 'root',
    }),
  ];
  for (let index = 1; index <= 40; index++) {
    history.push(
      commit({
        mark: index + 1,
        file: `queue/entry-${index}.txt`,
        contents: `${index}\n`,
        message: `queue ${index}`,
      })
    );
  }
  history.push(
    commit({
      ref: 'sibling',
      mark: 42,
      parent: 21,
      file: 'sibling/only.txt',
      contents: 'sibling\n',
      message: 'sibling-only commit',
    }),
    commit({
      mark: 43,
      parent: 41,
      file: 'apps/web/components/Button.tsx',
      contents: 'export const Button = 2;\n',
      message: 'combined head changes a component',
    })
  );
  // Marks 1..41 are the root and queue commits; 42 is the sibling and 43 HEAD.
  // get-mark reports their real IDs without one rev-parse subprocess per commit.
  for (let mark = 1; mark <= 43; mark++) history.push(`get-mark :${mark}\n`);
  history.push('done\n');
  return history.join('');
}
