// ASR-066. Keep this scan independent of a browser build so source validation
// can catch regressions even on routes that need authenticated test data.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const requireWeb = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
);
const postcss = requireWeb('postcss');
const baselinePath = 'docs/design-system/flat-button-baseline.json';
const buttonName = /(?:^|[^a-z])(?:button|btn|cta)(?:$|[^a-z])/i;
const buttonBinding =
  /(?:Button|BUTTON|Btn|BTN|Cta|CTA)(?:Class|Style|Variant|_CLASS|_STYLE|_VARIANT)/;
const buttonSelector =
  /(?:^|[\s>+~,(])button\b|\[role\s*=\s*['"]?button\b|[.#][\w-]*(?:button|btn|cta)[\w-]*|\[data-dsp-provider\]/i;
const effectName =
  /(?:^|[^a-z0-9])(?:bevel|sheen|(?:inner[-_])?highlight|top[-_]rim)(?:$|[^a-z0-9])/i;
const gradient = /(?:linear|radial|conic)-gradient\s*\(/i;
const variable = /var\(\s*(--[\w-]+)/g;

function paintEffect(property, value) {
  if (
    gradient.test(value) &&
    /^(?:background|mask)(?:-image)?$/.test(property)
  ) {
    return 'gradient';
  }
  if (property === 'box-shadow') {
    if (/(?:^|\s)inset(?:\s|$)/i.test(value)) return 'inset shadow';
    const layers = postcss.list
      .comma(value)
      .filter(layer => !/var\(--tw-ring(?:-offset)?-shadow\b/.test(layer));
    if (layers.length > 1) return 'stacked shadow';
  }
  return null;
}

function tokenProperty(name) {
  if (name.includes('shadow')) return 'box-shadow';
  if (/gradient|background|(?:^|-)bg(?:-|$)|fill|mask/.test(name))
    return 'background';
  return null;
}

function paintReasons(property, value, tokens, seen = new Set()) {
  const direct = paintEffect(property, value);
  if (direct) return [direct];
  return [
    ...new Set(
      [...value.matchAll(variable)].flatMap(([, name]) => {
        if (seen.has(name)) return [];
        if (effectName.test(name)) return ['highlight, sheen or bevel'];
        const next = new Set([...seen, name]);
        return [...(tokens.get(name) ?? [])].flatMap(token =>
          paintReasons(property, token, tokens, next)
        );
      })
    ),
  ];
}

function classReasons(value, tokens) {
  return value.split(/\s+/).flatMap(word => {
    const colon = word.lastIndexOf(
      ':',
      word.search(/[[(]/) < 0 ? word.length : word.search(/[[(]/)
    );
    const utility = word.slice(colon + 1).replace(/^!|!$/g, '');
    if (!utility.includes('tap-highlight-color') && effectName.test(utility))
      return [[word, 'highlight, sheen or bevel']];
    if (
      /^(?:bg-(?:gradient|linear|radial|conic)(?:-|$)|bg-\[.*gradient\()/.test(
        utility
      )
    ) {
      return [[word, 'gradient']];
    }
    if (
      /^inset-shadow-(?!none$)/.test(utility) ||
      /^shadow-\[.*\binset\b/.test(utility)
    ) {
      return [[word, 'inset shadow']];
    }
    if (
      /^(?:before|after):|:(?:before|after):/.test(word) &&
      /^bg-(?!transparent$)/.test(utility)
    ) {
      return [[word, 'painted pseudo-element']];
    }
    const arbitrary = utility.match(/^\[([\w-]+):(.+)\]$/);
    const shorthand = utility.match(/^(shadow|bg|mask)-[[(](.+)[\])]$/);
    const named = utility.match(/^(shadow|bg|mask)-([\w-]+)$/);
    const property =
      arbitrary?.[1] ??
      (shorthand || named ? tokenProperty((shorthand ?? named)[1]) : null);
    if (!property) return [];
    let paint = arbitrary?.[2] ?? shorthand?.[2] ?? '';
    if (named) {
      const prefix = named[1] === 'bg' ? 'background-image' : named[1];
      paint = `var(--${prefix}-${named[2]}) var(--color-${named[2]})`;
    }
    if (paint.startsWith('--')) paint = `var(${paint})`;
    return paintReasons(property, paint.replaceAll('_', ' '), tokens).map(
      reason => [word, reason]
    );
  });
}

function visitSource(path, source, tokens, report, buttonClasses) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const bindings = new Map();
  function collect(node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      bindings.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, collect);
  }
  collect(file);

  const checked = new Set();
  function inspect(node, context, seen = new Set()) {
    if (!node || seen.has(node)) return;
    seen.add(node);
    if (ts.isIdentifier(node)) {
      const binding = bindings.get(node.text);
      if (binding) inspect(binding, context, seen);
      return;
    }
    if (
      !checked.has(node) &&
      (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node))
    ) {
      const { text } = node;
      const property = ts.isPropertyAssignment(node.parent)
        ? node.parent.name
            .getText(file)
            .replace(/['"]/g, '')
            .replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
        : '';
      const isClasses =
        context === 'classes' ||
        /\bbg-btn-/.test(text) ||
        /\bshadow-button-inset\b/.test(text);
      if (isClasses) {
        checked.add(node);
        for (const word of text.split(/\s+/)) {
          if (/^[\w-]+$/.test(word)) buttonClasses.add(word);
        }
        for (const [word, reason] of classReasons(text, tokens))
          report(
            word,
            reason,
            file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
          );
      }
      if (property) {
        for (const reason of paintReasons(property, text, tokens)) {
          if (context === 'style') {
            checked.add(node);
            report(
              `${property}: ${text}`,
              reason,
              file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
            );
          }
        }
      }
    }
    if (ts.isPropertyAssignment(node)) {
      inspect(node.initializer, context, seen);
      return;
    }
    ts.forEachChild(node, child => inspect(child, context, seen));
  }

  function visit(node) {
    if (ts.isJsxOpeningLikeElement(node)) {
      const tag = node.tagName.getText(file);
      const attrs = node.attributes.properties;
      const isButton =
        buttonName.test(tag) ||
        /Button$/.test(tag) ||
        attrs.some(
          attr =>
            ts.isJsxAttribute(attr) &&
            attr.name.getText(file) === 'role' &&
            attr.initializer?.getText(file).match(/^['"]button['"]$/)
        );
      if (isButton) {
        for (const attr of attrs) {
          if (!ts.isJsxAttribute(attr) || !attr.initializer) continue;
          const name = attr.name.getText(file);
          if (name === 'className') inspect(attr.initializer, 'classes');
          if (name === 'style') {
            const style = attr.initializer;
            inspect(style, 'style');
          }
        }
      }
    }
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      (buttonBinding.test(node.name.getText(file)) ||
        (/(?:^|\/)[^/]*button[^/]*\.[jt]sx$/i.test(path) &&
          /class|variant|style/i.test(node.name.getText(file))))
    )
      inspect(node.initializer, 'classes');
    if (
      ts.isStringLiteralLike(node) &&
      /\bbg-btn-|\bshadow-button-inset\b/.test(node.text)
    )
      inspect(node);
    ts.forEachChild(node, visit);
  }
  visit(file);
}

export function scan(files) {
  const tokens = new Map();
  const css = new Map();
  const violations = [];
  const buttonClasses = new Set();
  for (const [path, source] of files) {
    if (!path.endsWith('.css')) continue;
    const sheet = postcss.parse(source, { from: path });
    css.set(path, sheet);
    sheet.walkDecls(/^--/, decl => {
      const values = tokens.get(decl.prop) ?? new Set();
      values.add(decl.value);
      tokens.set(decl.prop, values);
    });
  }
  const reporter = path => (subject, reason, line) => {
    violations.push({ path, subject, reason, line });
  };
  for (const [path, source] of files) {
    if (!path.endsWith('.css'))
      visitSource(path, source, tokens, reporter(path), buttonClasses);
  }
  for (const [path, sheet] of css) {
    const report = reporter(path);
    function inspect(decl) {
      const { prop, value } = decl;
      const line = decl.source.start.line;
      const property = prop.startsWith('--') ? tokenProperty(prop) : prop;
      const rules = [];
      for (let parent = decl.parent; parent; parent = parent.parent) {
        if (parent.type === 'rule') rules.push(parent.selector);
        if (parent.type === 'atrule' && parent.name === 'utility')
          rules.push(`.${parent.params}`);
      }
      const button = rules.some(
        selector =>
          buttonSelector.test(selector) ||
          [...selector.matchAll(/\.([\w-]+)/g)].some(
            ([, name]) =>
              buttonClasses.has(name) && /^\.[\w-]+(?::|$)/.test(selector)
          )
      );
      const subject =
        `${rules.reverse().join(' ') || '@root'} ${prop}: ${value}`.replace(
          /\s+/g,
          ' '
        );
      if (prop.startsWith('--') && !buttonName.test(prop) && !button) return;
      if (!button && !buttonName.test(prop)) return;
      if (
        (!prop.includes('tap-highlight-color') && effectName.test(prop)) ||
        rules.some(selector => effectName.test(selector))
      ) {
        report(subject, 'highlight, sheen or bevel', line);
      }
      if (property) {
        for (const reason of paintReasons(property, value, tokens))
          report(subject, reason, line);
      }
      if (
        /^background(?:-color)?$/.test(prop) &&
        !/^(?:none|transparent)$/.test(value) &&
        rules.some(selector => /::?(?:before|after)\b/.test(selector))
      ) {
        report(subject, 'painted pseudo-element', line);
      }
    }
    sheet.walkDecls(inspect);
    sheet.walkAtRules('apply', rule => {
      if (
        rule.parent.type !== 'rule' ||
        !buttonSelector.test(rule.parent.selector)
      )
        return;
      for (const [word, reason] of classReasons(rule.params, tokens)) {
        report(
          `${rule.parent.selector} @apply ${word}`,
          reason,
          rule.source.start.line
        );
      }
    });
  }
  return violations;
}

export function excessViolations(violations, baseline) {
  const remaining = new Map(Object.entries(baseline));
  return violations.filter(({ path, subject, reason }) => {
    const key = [path, subject, reason].join(' | ');
    const allowed = remaining.get(key) ?? 0;
    if (allowed === 0) return true;
    remaining.set(key, allowed - 1);
    return false;
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const paths = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      'apps/web',
      'packages/ui',
    ],
    {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    }
  )
    .split('\0')
    .filter(
      path =>
        /\.(?:css|[jt]sx?)$/.test(path) &&
        !/\.(?:test|spec|stories|d)\.[jt]sx?$|\/(?:__tests__|tests|e2e|fixtures|public)\//.test(
          path
        )
    );
  const violations = scan(
    [...new Set(paths)].flatMap(path => {
      try {
        return [[path, readFileSync(path, 'utf8')]];
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return [];
      }
    })
  );
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const failures = excessViolations(violations, baseline);
  const [mode, base] = process.argv.slice(2);
  if (mode === '--base') {
    const priorPath = execFileSync(
      'git',
      ['ls-tree', '--name-only', base, '--', baselinePath],
      { encoding: 'utf8' }
    ).trim();
    if (priorPath) {
      const prior = JSON.parse(
        execFileSync('git', ['show', `${base}:${baselinePath}`], {
          encoding: 'utf8',
        })
      );
      for (const [key, count] of Object.entries(baseline)) {
        if (
          Number.isSafeInteger(count) &&
          count > 0 &&
          count <= (prior[key] ?? 0)
        )
          continue;
        console.error(`ASR-066: baseline may only shrink (${key}).`);
        process.exitCode = 1;
      }
    }
  }
  if (mode === '--inventory') {
    const counts = {};
    for (const { path, subject, reason } of violations) {
      const key = [path, subject, reason].join(' | ');
      counts[key] = (counts[key] ?? 0) + 1;
    }
    console.log(
      JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 2)
    );
    process.exit(0);
  }
  const stale =
    Object.values(baseline).reduce((sum, count) => sum + count, 0) -
    (violations.length - failures.length);
  if (stale) console.error(`ASR-066: remove ${stale} stale baseline entries.`);
  for (const { path, line, subject, reason } of failures) {
    console.error(`${path}:${line} ASR-066 ${reason} (${subject})`);
  }
  console.log(
    `ASR-066 flat buttons: ${failures.length} new, ${violations.length - failures.length} baselined.`
  );
  if (failures.length || stale) process.exitCode = 1;
}
