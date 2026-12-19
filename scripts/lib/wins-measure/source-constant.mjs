// Measure a named constant from a tracked source file: the claim's query is
// `grep -n NAME path`, so the value is the declared arithmetic expression
// evaluated exactly (numbers and + - * / ( ) only — never eval).
import { readFileSync } from 'node:fs';

/** @param {string} text */
export function evalArithmetic(text) {
  const tokens = String(text).match(/(\d+(?:\.\d+)?|[()+\-*/])/g) ?? [];
  if (!tokens.length) throw new Error('no arithmetic tokens');
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const expr = () => {
    let value = term();
    while (peek() === '+' || peek() === '-') {
      const op = next();
      const rhs = term();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  };
  const term = () => {
    let value = factor();
    while (peek() === '*' || peek() === '/') {
      const op = next();
      const rhs = factor();
      value = op === '*' ? value * rhs : value / rhs;
    }
    return value;
  };
  const factor = () => {
    if (peek() === '(') {
      next();
      const value = expr();
      if (next() !== ')') throw new Error('unbalanced parentheses');
      return value;
    }
    const token = next();
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error(`bad token: ${token}`);
    return value;
  };
  const value = expr();
  if (i !== tokens.length) throw new Error('trailing tokens');
  return value;
}

/** Find the declaration line for a constant name, matched as a substring of the identifier. */
export function findDeclaration(lines, name) {
  const hits = [];
  lines.forEach((line, index) => {
    const match = line.match(
      /(?:const|let|var)\s+([A-Za-z0-9_]+)\s*[:=]\s*([^;]+);?/
    );
    if (match && match[1].includes(name))
      hits.push({ line: index + 1, ident: match[1], expr: match[2].trim() });
  });
  if (hits.length !== 1) {
    if (!hits.length)
      throw new Error(`source-constant: no declaration for ${name}`);
    throw new Error(
      `source-constant: ${name} is ambiguous (${hits.length} declarations)`
    );
  }
  return hits[0];
}

/**
 * @param {{ file: string, constant: string }} spec
 * @param {{ readFile?: (path: string, encoding?: string) => string | Buffer, cwd?: string }} [io]
 * @returns {{ value: number, evidence: string }}
 */
export function measureSourceConstant(spec, io = {}) {
  const read = io.readFile ?? readFileSync;
  const text = String(read(spec.file, 'utf8'));
  const declaration = findDeclaration(text.split('\n'), spec.constant);
  const value = evalArithmetic(declaration.expr);
  if (!Number.isFinite(value))
    throw new Error(
      `source-constant: ${spec.constant} did not evaluate to a number`
    );
  return {
    value,
    evidence: `${spec.file}:${declaration.line} ${declaration.ident} = ${declaration.expr} (= ${value})`,
  };
}
