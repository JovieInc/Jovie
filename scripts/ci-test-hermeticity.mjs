import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const TEST_ROOTS = ['scripts/', '.github/scripts/'];
const TEST_FILE =
  /(?:\.(?:test|spec)\.(?:[cm]?[jt]sx?|py|sh)$|(?:^|\/)(?:test[_-][^/]+|[^/]+[_-]test)\.(?:py|sh)$)/;
const GH_COMMAND =
  /(?:^|[;&|]\s*|\$\(\s*)(?:(?:if|then|elif|else|do|exec|command|env)\s+)*(?:[\w/.-]+\/)?gh(?=$|[\s;&|)])/;
const SUBPROCESS =
  /^(?:spawn(?:Sync)?|exec(?:File)?(?:Sync)?|execa(?:Sync|Command|CommandSync)?|sh|shell|runCommand|runGh)$/;
const SHELL_ENV = /\$(?:\{)?(GITHUB_[A-Z0-9_]+)/g;

function property(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node))
    return literal(node.argumentExpression);
  if (ts.isIdentifier(node)) return node.text;
  return '';
}

function literal(node) {
  if (!node) return '';
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) return `${node.head.text} `;
  return '';
}

function launch(values) {
  const first = values[0]?.trim();
  return (
    GH_COMMAND.test(first ?? '') ||
    (/(?:^|\/)(?:ba|da|z)?sh$/.test(first ?? '') &&
      values.slice(1).some(value => GH_COMMAND.test(value.trim())))
  );
}

export function javascriptFindings(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const findings = [];
  const envAliases = new Set();
  const subprocessAliases = new Set();

  for (const node of tree.statements) {
    if (
      !ts.isImportDeclaration(node) ||
      !node.importClause?.namedBindings ||
      !ts.isNamedImports(node.importClause.namedBindings)
    )
      continue;
    const module = literal(node.moduleSpecifier).replace(/^node:/, '');
    for (const item of node.importClause.namedBindings.elements) {
      const name = (item.propertyName ?? item.name).text;
      if (module === 'process' && name === 'env')
        envAliases.add(item.name.text);
      if (module === 'child_process' && SUBPROCESS.test(name))
        subprocessAliases.add(item.name.text);
    }
  }

  const isEnv = node =>
    (ts.isIdentifier(node) && envAliases.has(node.text)) ||
    ((ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)) &&
      property(node) === 'env' &&
      (node.expression.getText(tree) === 'process' ||
        node.expression.getText(tree) === 'globalThis.process'));

  const add = (kind, key, node) =>
    findings.push({
      identity: `${kind}:${key}`,
      line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
    });

  function visit(node) {
    if (
      (ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node)) &&
      isEnv(node.expression) &&
      /^GITHUB_/.test(property(node)) &&
      !(
        ts.isDeleteExpression(node.parent) ||
        (ts.isBinaryExpression(node.parent) &&
          node.parent.left === node &&
          node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken)
      )
    ) {
      add('env', property(node), node);
    }
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      isEnv(node.initializer)
    ) {
      if (ts.isIdentifier(node.name)) envAliases.add(node.name.text);
      if (ts.isObjectBindingPattern(node.name)) {
        for (const binding of node.name.elements) {
          const key =
            property(binding.propertyName ?? binding.name) ||
            literal(binding.propertyName);
          if (/^GITHUB_/.test(key)) add('env', key, binding);
        }
      }
    }
    if (ts.isCallExpression(node)) {
      const name = property(node.expression);
      const [command, argv] = node.arguments;
      if (
        (SUBPROCESS.test(name) || subprocessAliases.has(name)) &&
        launch([
          literal(command),
          ...(argv && ts.isArrayLiteralExpression(argv)
            ? argv.elements.map(literal)
            : []),
        ])
      ) {
        add('gh', name, node);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return findings;
}

function shellFindings(source) {
  return source.split('\n').flatMap((raw, index) => {
    const line = raw.replace(/'(?:[^']*)'/g, "''").trim();
    if (!line || line.startsWith('#')) return [];
    return [
      ...[...line.matchAll(SHELL_ENV)].map(([, key]) => ({
        identity: `env:${key}`,
        line: index + 1,
      })),
      ...(GH_COMMAND.test(line)
        ? [{ identity: 'gh:shell', line: index + 1 }]
        : []),
    ];
  });
}

function findings(file, source) {
  if (file.endsWith('.py')) {
    return JSON.parse(
      execFileSync(
        'python3',
        [fileURLToPath(new URL('./ci-test-hermeticity.py', import.meta.url))],
        {
          input: source,
          encoding: 'utf8',
        }
      )
    );
  }
  if (file.endsWith('.sh')) return shellFindings(source);
  return javascriptFindings(file, source);
}

function addedFindings(before, after) {
  const previous = new Map();
  for (const { identity } of before) {
    previous.set(identity, (previous.get(identity) ?? 0) + 1);
  }
  return after.filter(({ identity }) => {
    const n = previous.get(identity) ?? 0;
    if (!n) return true;
    previous.set(identity, n - 1);
    return false;
  });
}

export function scan(baseRef, cwd = process.cwd()) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
  const trusted = git(
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${baseRef}^{commit}`
  ).trim();
  const base = git('merge-base', trusted, 'HEAD').trim();
  const files = new Set([
    ...git(
      'diff',
      '--name-only',
      '-z',
      '--no-renames',
      base,
      '--',
      ...TEST_ROOTS
    ).split('\0'),
    ...git(
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
      '--',
      ...TEST_ROOTS
    ).split('\0'),
  ]);
  const previousFiles = new Set(
    git('ls-tree', '-r', '--name-only', '-z', base, '--', ...TEST_ROOTS).split(
      '\0'
    )
  );
  return [...files]
    .filter(file => TEST_FILE.test(file))
    .flatMap(file => {
      const path = join(cwd, file);
      if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return [];
      const before = previousFiles.has(file)
        ? findings(file, git('show', `${base}:${file}`))
        : [];
      return addedFindings(
        before,
        findings(file, readFileSync(path, 'utf8'))
      ).map(finding => ({ file, ...finding }));
    });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.argv.length !== 4 || process.argv[2] !== '--base') {
    console.error('Usage: node scripts/ci-test-hermeticity.mjs --base <ref>');
    process.exitCode = 2;
  } else {
    const added = scan(process.argv[3]);
    for (const { file, line, identity } of added) {
      console.error(
        `${file}:${line}: ${identity}; inject a synthetic CI context or stub GitHub at the command boundary.`
      );
    }
    if (added.length) process.exitCode = 1;
    else
      console.log(
        'CI test hermeticity: no new direct GitHub environment reads or gh launches'
      );
  }
}
