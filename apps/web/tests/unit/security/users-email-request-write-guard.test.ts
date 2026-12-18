import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guard: no API route may persist a request body or query email onto
 * users.email. The signed-in address comes from the verified Better Auth
 * session. Allowlist entries are reviewed exceptions and must not be added
 * to silence a caller-supplied write.
 */
const API_ROOT = join(process.cwd(), 'app/api');

const ALLOWLIST = new Set<string>([
  // empty — do not add a route that copies a caller-supplied email onto users.email
]);

const REQUEST_EMAIL =
  /(?:searchParams|query)\.get\(\s*['"]email['"]\s*\)|\b(?:body|payload|parsed|parsedBody|input)\.email\b|\bdata\.email\b|result\.data\.email\b|request\.json\(\)/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function readBalanced(source: string, openAt: number): string | null {
  const open = source[openAt];
  const close = open === '{' ? '}' : open === '(' ? ')' : null;
  if (!close) return null;
  let depth = 0;
  let quote: '"' | "'" | '`' | null = null;
  for (let i = openAt; i < source.length; i++) {
    const char = source[i];
    if (quote) {
      if (char === '\\') {
        i++;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === open) depth++;
    if (char === close) {
      depth--;
      if (depth === 0) return source.slice(openAt, i + 1);
    }
  }
  return null;
}

function splitTopLevel(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: '"' | "'" | '`' | null = null;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i];
    if (quote) {
      if (char === '\\') {
        i++;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if ('{[('.includes(char)) depth++;
    if ('}])'.includes(char)) depth--;
    if (char === ',' && depth === 0) {
      parts.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(inner.slice(start));
  return parts;
}

function emailWriteExpressions(source: string): string[] {
  const exprs: string[] = [];
  const updateRe = /\.update\(\s*users\s*\)/g;
  for (const match of source.matchAll(updateRe)) {
    const from = match.index ?? 0;
    const window = source.slice(from, from + 1500);
    const setAt = window.search(/\.set\(\s*\{/);
    if (setAt < 0) continue;
    const braceAt = from + setAt + window.slice(setAt).indexOf('{');
    const block = readBalanced(source, braceAt);
    if (!block) continue;
    if (
      /\.\.\.\s*(?:body|payload|parsed|parsedBody|input|result\.data)\b/.test(
        block
      )
    ) {
      exprs.push(block);
    }
    for (const prop of splitTopLevel(block.slice(1, -1))) {
      const trimmed = prop.trim();
      const named = /^email\s*:\s*([\s\S]+)$/.exec(trimmed);
      if (named) exprs.push(named[1].trim());
      else if (/^email\s*$/.test(trimmed)) exprs.push('email');
    }
  }

  for (const match of source.matchAll(
    /UPDATE\s+"?users"?\s+SET\s+email\s*=\s*([^,;\n]+)/gi
  )) {
    exprs.push(match[1].trim());
  }
  return exprs;
}

function isRequestSourceExpr(expr: string): boolean {
  return (
    REQUEST_EMAIL.test(expr) ||
    /\b(?:body|payload|parsed|parsedBody|input|result\.data|searchParams|query)\b/.test(
      expr
    )
  );
}

function isRequestDerived(
  source: string,
  expr: string,
  seen = new Set<string>()
): boolean {
  const trimmed = expr.trim().replace(/;$/, '');
  if (/^(?:null|undefined)$/.test(trimmed)) return false;
  if (/^['"`]/.test(trimmed)) return false;
  if (REQUEST_EMAIL.test(trimmed)) return true;
  if (trimmed.startsWith('{') && isRequestSourceExpr(trimmed)) return true;

  const wrapped = /^(?:normalizeEmail|String)\(\s*([\s\S]+)\s*\)$/.exec(
    trimmed
  );
  if (wrapped) return isRequestDerived(source, wrapped[1], seen);

  const nullish = /^([\s\S]+?)\s*\?\?/.exec(trimmed);
  if (nullish && !/^[A-Za-z_][\w]*$/.test(trimmed)) {
    return isRequestDerived(source, nullish[1], seen);
  }

  const ident = /^[A-Za-z_][\w]*$/.exec(trimmed)?.[0];
  if (!ident || seen.has(ident)) return false;
  seen.add(ident);

  const destructure = new RegExp(
    `\\b(?:const|let)\\s*\\{[^}]*\\b${ident}\\b[^}]*\\}\\s*=\\s*([^;\\n]+)`
  );
  const destructured = destructure.exec(source);
  if (destructured && isRequestSourceExpr(destructured[1])) return true;

  const assigned = new RegExp(
    `\\b(?:const|let|var)\\s+${ident}\\s*=\\s*([^;\\n]+)`
  ).exec(source);
  if (assigned) return isRequestDerived(source, assigned[1], seen);
  return false;
}

export function requestEmailWrites(source: string): string[] {
  const cleaned = stripComments(source);
  return emailWriteExpressions(cleaned).filter(expr =>
    isRequestDerived(cleaned, expr)
  );
}

describe('API routes do not persist a request email onto users.email', () => {
  it('flags a body email written onto users.email', () => {
    const sample = `
      const result = accountEmailSyncSchema.safeParse(payload);
      const { email } = result.data;
      await db.update(users).set({ email, updatedAt: new Date() });
    `;
    expect(requestEmailWrites(sample)).toEqual(['email']);
  });

  it('flags a query email written onto users.email', () => {
    const sample = `
      const email = request.nextUrl.searchParams.get('email');
      await db.update(users).set({ email: normalizeEmail(email) });
    `;
    expect(requestEmailWrites(sample).length).toBeGreaterThan(0);
  });

  it('allows a verified session email and a literal clear', () => {
    const sample = `
      const sessionEmail = normalizeEmail(session.user.email ?? '');
      const bodyEmail = bodyResult.data.email;
      if (bodyEmail && normalizeEmail(bodyEmail) !== sessionEmail) return;
      await db.update(users).set({ email: sessionEmail, updatedAt: new Date() });
      await db.update(users).set({ email: null });
    `;
    expect(requestEmailWrites(sample)).toEqual([]);
  });

  it('has no request-derived users.email writes under app/api', () => {
    const violations = sourceFiles(API_ROOT).flatMap(path => {
      const rel = relative(process.cwd(), path);
      if (ALLOWLIST.has(rel)) return [];
      return requestEmailWrites(readFileSync(path, 'utf8')).map(
        expr => `${rel} writes users.email from request (${expr})`
      );
    });

    expect(violations).toEqual([]);
  });
});
