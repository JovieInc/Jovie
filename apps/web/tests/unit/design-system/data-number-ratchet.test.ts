import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  announceShrink,
  compareToBaseline,
  tightenBaseline,
} from '../../../../../scripts/lib/shrink-only-baseline.mjs';
import baseline from './data-number.baseline.json';

const components = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../components'
);
const methods = new Set(['toFixed', 'toLocaleString']);

function countRawFormatting(source: string): number {
  // Only parse files containing a candidate spelling. Escapes can hide the
  // spelling from this prefilter, so they always fall through to the parser.
  if (!/toFixed|toLocaleString|[}"'`][KM]\b|\\/u.test(source)) return 0;

  const file = ts.createSourceFile(
    'component.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  let count = 0;
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (
        (ts.isPropertyAccessExpression(callee) &&
          methods.has(callee.name.text)) ||
        (ts.isElementAccessExpression(callee) &&
          ts.isStringLiteral(callee.argumentExpression) &&
          methods.has(callee.argumentExpression.text))
      ) {
        count++;
      }
    }
    if (
      (ts.isTemplateSpan(node) && /^[KM]\b/u.test(node.literal.text)) ||
      (ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
        ts.isStringLiteralLike(node.right) &&
        /^[KM]\b/u.test(node.right.text))
    ) {
      count++;
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return count;
}

function scanComponents() {
  return Object.fromEntries(
    readdirSync(components, { recursive: true, withFileTypes: true })
      .filter(
        file =>
          file.isFile() &&
          /\.[jt]sx?$/u.test(file.name) &&
          !/\.(test|stories|spec)\.[jt]sx?$/u.test(file.name)
      )
      .map(file => {
        const path = join(file.parentPath, file.name);
        const relativePath = relative(components, path);
        return [
          relativePath,
          countRawFormatting(readFileSync(path, 'utf8')),
        ] as const;
      })
      .filter(([, count]) => count > 0)
      .sort(([left], [right]) => left.localeCompare(right))
  );
}

describe('number formatting lint ratchet', () => {
  it('detects raw formatting calls and hand-built suffixes', () => {
    expect(
      countRawFormatting(
        [
          'value.toFixed(1)',
          'value?.toLocaleString()',
          "value['toFixed'](2)",
          '`${value}K streams`',
          "value + 'M'",
          'formatDataNumber(value)',
          '// value.toFixed(2)',
        ].join('\n')
      )
    ).toBe(5);
  });

  it('still parses escaped spellings', () => {
    expect(countRawFormatting(String.raw`value.to\u0046ixed(1)`)).toBe(1);
    expect(countRawFormatting(String.raw`value + '\x4d'`)).toBe(1);
  });

  it('rejects growth in raw number formatting', () => {
    const current = scanComponents();
    const { growth, shrink } = compareToBaseline(current, baseline);
    expect(growth, 'Use formatDataNumber for new numeric displays.').toEqual(
      []
    );
    if (process.env.TIGHTEN_BASELINES === '1' && shrink.length > 0) {
      const next = tightenBaseline(current, baseline).baseline;
      const path = join(
        dirname(fileURLToPath(import.meta.url)),
        'data-number.baseline.json'
      );
      writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`);
    } else {
      announceShrink('data-number', shrink);
    }
  });
});
