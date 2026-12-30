import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { buildAppRouteIndex } from './pr-visual-capture-first-party-status.mjs';
import { readMovedPages, servedAddress } from './pr-visual-served-address.mjs';

const ROUTES_PATH = 'apps/web/constants/routes.ts';
const REDIRECT_CALLEE = /\b(?:redirect|permanentRedirect)\s*\(/u;
const INTERCEPT = /\/\(\.+/u;

/** @type {Map<string, Map<string, string>>} */
const appRoutesCache = new Map();

function skipQuotedValue(source, start) {
  const quote = source[start];
  for (let i = start + 1; i < source.length; i++) {
    if (source[i] === '\\') {
      i += 1;
      continue;
    }
    if (source[i] === quote) return i + 1;
  }
  return source.length;
}

function findClosingDelimiter(source, start, open, close) {
  let depth = 0;
  for (let cursor = start; cursor < source.length; cursor += 1) {
    const character = source[cursor];
    if (character === '"' || character === "'" || character === '`') {
      cursor = skipQuotedValue(source, cursor) - 1;
      continue;
    }
    if (character === open) depth += 1;
    if (character === close) {
      depth -= 1;
      if (depth === 0) return cursor;
    }
  }
  return -1;
}

export function extractDefaultPageBody(source) {
  const defaultFunction = /\bexport\s+default\s+(?:async\s+)?function\b/u.exec(
    source
  );
  if (!defaultFunction) return source;
  const parameterStart = source.indexOf('(', defaultFunction.index);
  const parameterEnd =
    parameterStart === -1
      ? -1
      : findClosingDelimiter(source, parameterStart, '(', ')');
  const bodyStart =
    parameterEnd === -1 ? -1 : source.indexOf('{', parameterEnd);
  const bodyEnd =
    bodyStart === -1 ? -1 : findClosingDelimiter(source, bodyStart, '{', '}');
  if (bodyStart !== -1 && bodyEnd !== -1)
    return source.slice(bodyStart + 1, bodyEnd);
  return source;
}

export function isRedirectOnlyPageSource(source) {
  if (!REDIRECT_CALLEE.test(source)) return false;
  const pageBody = extractDefaultPageBody(source);
  if (/\breturn\b/u.test(pageBody)) return false;
  if (!REDIRECT_CALLEE.test(pageBody)) return false;

  const stripped = pageBody
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/\/\/[^\n]*/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return /^(?:redirect|permanentRedirect)\s*\([\s\S]+\)\s*;?$/u.test(stripped);
}

function loadAppRoutes(root) {
  const key = path.resolve(root);
  const cached = appRoutesCache.get(key);
  if (cached) return cached;
  const absolute = path.join(root, ROUTES_PATH);
  const source = readFileSync(absolute, 'utf8');
  const start = source.indexOf('export const APP_ROUTES');
  const end = source.indexOf('} as const', start);
  const block = end > start ? source.slice(start, end) : source;
  const routes = new Map();
  for (const match of block.matchAll(/^\s*([A-Z_]+):\s*'([^']+)',/gmu))
    routes.set(match[1], match[2]);
  appRoutesCache.set(key, routes);
  return routes;
}

function resolveAppRoutesRef(ref, routes) {
  const match = /^APP_ROUTES\.([A-Z_]+)$/u.exec(ref.trim());
  if (!match) return null;
  return routes.get(match[1]) ?? null;
}

function resolveTemplateLiteral(template, routes) {
  if (!template.startsWith('`') || !template.endsWith('`')) return null;
  const inner = template.slice(1, -1);
  if (/\$\{(?!APP_ROUTES\.)/u.test(inner)) return null;
  const resolved = inner.replace(
    /\$\{APP_ROUTES\.([A-Z_]+)\}/gu,
    (_, key) => routes.get(key) ?? ''
  );
  if (resolved.includes('${') || !resolved.startsWith('/')) return null;
  return resolved;
}

function readFunctionBody(source, name) {
  const decl = new RegExp(
    `(?:export\\s+)?function\\s+${name}\\s*\\([^)]*\\)\\s*(?::[^{]*)?\\s*\\{`,
    'u'
  ).exec(source);
  if (!decl) return null;
  const bodyStart = decl.index + decl[0].length - 1;
  const bodyEnd = findClosingDelimiter(source, bodyStart, '{', '}');
  if (bodyEnd === -1) return null;
  return source.slice(bodyStart + 1, bodyEnd);
}

function resolveHelperReturnFromBody(body, routes) {
  if (!body) return null;
  const tab = body.match(
    /new\s+URLSearchParams\(\[\s*\[\s*['"]tab['"],\s*['"]([^'"]+)['"]\s*\]\s*\]/u
  )?.[1];
  const routeKey = body.match(
    /`\$\{APP_ROUTES\.([A-Z_]+)\}\?\$\{params\.toString\(\)\}`/u
  )?.[1];
  if (tab && routeKey) {
    const base = routes.get(routeKey);
    if (base) return `${base}?tab=${tab}`;
  }

  const direct = body.match(
    /return\s+`\$\{APP_ROUTES\.([A-Z_]+)\}([^`]*?)`\s*;?/u
  );
  if (direct) {
    const base = routes.get(direct[1]);
    if (base && !direct[2].includes('${')) return `${base}${direct[2]}`;
  }

  const ternary = body.match(
    /return\s+\w+\s*\?\s*`[^`]*`\s*:\s*(APP_ROUTES\.[A-Z_]+)\s*;?/u
  );
  if (ternary) return resolveAppRoutesRef(ternary[1], routes);

  return null;
}

function resolveTsImportPath(specifier, fromDir, root) {
  const target = specifier.startsWith('@/')
    ? path.join(root, 'apps/web', specifier.slice(2))
    : path.resolve(fromDir, specifier);
  const candidates = [
    target,
    `${target}.ts`,
    `${target}.tsx`,
    path.join(target, 'index.ts'),
    path.join(target, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function resolveLocalRedirectHelper(name, source, routes) {
  return resolveHelperReturnFromBody(readFunctionBody(source, name), routes);
}

function resolveImportedRedirectHelper(name, pageFile, source, root, routes) {
  const importLine = new RegExp(
    `import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*['"]([^'"]+)['"]`,
    'u'
  ).exec(source);
  if (!importLine) return null;
  const helperFile = resolveTsImportPath(
    importLine[1],
    path.dirname(path.join(root, pageFile)),
    root
  );
  if (!helperFile) return null;
  const helperSource = readFileSync(helperFile, 'utf8');
  return resolveLocalRedirectHelper(name, helperSource, routes);
}

export function resolveRedirectArgument(
  argument,
  pageFile,
  source,
  routes,
  root
) {
  const arg = argument.replace(/^\s*await\s+/u, '').trim();
  if (!arg) return null;

  const literal = /^['"]([^'"]+)['"]$/u.exec(arg);
  if (literal) return literal[1];

  if (/\?[^'"]*:/u.test(arg) || /&&|\|\||\bqueryString\b/u.test(arg))
    return null;

  const routeOnly = resolveAppRoutesRef(arg, routes);
  if (routeOnly) return routeOnly;

  if (arg.startsWith('`')) return resolveTemplateLiteral(arg, routes);

  const helperCall = /^([a-zA-Z0-9_]+)\s*\(/u.exec(arg);
  if (helperCall) {
    const local = resolveLocalRedirectHelper(helperCall[1], source, routes);
    if (local) return local;
    return resolveImportedRedirectHelper(
      helperCall[1],
      pageFile,
      source,
      root,
      routes
    );
  }

  return null;
}

export function extractRedirectCallArgument(pageBody) {
  const callee = REDIRECT_CALLEE.exec(pageBody);
  if (!callee) return null;
  const openParen = pageBody.indexOf('(', callee.index);
  const closeParen = findClosingDelimiter(pageBody, openParen, '(', ')');
  if (closeParen === -1) return null;
  return pageBody.slice(openParen + 1, closeParen).trim();
}

function staticUrlForPageFile(file, root, serves, moved) {
  if (INTERCEPT.test(file) || file.includes('[')) return null;
  const rel = file
    .replace(/^apps\/web\/app\//u, '')
    .replace(
      /\/(?:page|layout|template|error|global-error|not-found|loading|default)\.tsx$/u,
      ''
    );
  const parts = rel.split('/').filter(Boolean);
  if (parts.some(segment => segment.includes('['))) return null;
  const kept = parts.filter(
    segment =>
      !(segment.startsWith('(') && segment.endsWith(')')) &&
      !segment.startsWith('@')
  );
  const url = `/${kept.join('/')}`.replace(/\/$/u, '') || '/';
  return servedAddress(url, moved);
}

/** @type {Map<string, Map<string, string>>} */
const pathnameToPageCache = new Map();

function pathnameToStaticPage(root) {
  const key = path.resolve(root);
  const cached = pathnameToPageCache.get(key);
  if (cached) return cached;
  const serves = buildAppRouteIndex(root);
  const moved = readMovedPages(root);
  const map = new Map();
  const appDir = path.join(root, 'apps/web/app');
  const walk = dir => {
    for (const ent of readdirSync(dir)) {
      const absolute = path.join(dir, ent);
      if (statSync(absolute).isDirectory()) walk(absolute);
      else if (ent === 'page.tsx') {
        const pageFile = path.relative(root, absolute).replace(/\\/g, '/');
        const url = staticUrlForPageFile(pageFile, root, serves, moved);
        if (url) map.set(url, pageFile);
      }
    }
  };
  walk(appDir);
  pathnameToPageCache.set(key, map);
  return map;
}

function chainRedirectStubTarget(target, root, depth = 0) {
  if (depth > 5) return target;
  const pathname = target.split('?')[0];
  const pageFile = pathnameToStaticPage(root).get(pathname);
  if (!pageFile) return target;
  const source = readFileSync(path.join(root, pageFile), 'utf8');
  if (!isRedirectOnlyPageSource(source)) return target;
  const routes = loadAppRoutes(root);
  const argument = extractRedirectCallArgument(extractDefaultPageBody(source));
  const next = argument
    ? resolveRedirectArgument(argument, pageFile, source, routes, root)
    : null;
  if (!next || next === target) return target;
  return chainRedirectStubTarget(next, root, depth + 1);
}

/**
 * Resolve a redirect-only page module to the static URL capture should target.
 * Returns null when the page is not a redirect stub.
 * Throws when it is a stub but the destination cannot be resolved (fail loud).
 */
export function resolveRedirectStubCaptureTarget(pageFile, root) {
  const absolute = path.join(root, pageFile);
  const source = readFileSync(absolute, 'utf8');
  if (!isRedirectOnlyPageSource(source)) return null;

  const routes = loadAppRoutes(root);
  const argument = extractRedirectCallArgument(extractDefaultPageBody(source));
  if (!argument) {
    throw new Error(
      `Redirect stub ${pageFile} has no redirect() call in the default export.`
    );
  }

  const target = resolveRedirectArgument(
    argument,
    pageFile,
    source,
    routes,
    root
  );
  if (!target) {
    throw new Error(
      `Redirect stub ${pageFile} does not resolve to a static capture target (argument: ${argument}).`
    );
  }
  return chainRedirectStubTarget(target, root);
}

/** Replace a redirect-stub page URL with its resolved capture destination. */
export function captureUrlForPage(file, url, root) {
  if (!/\/page\.tsx$/u.test(file)) return url;
  const target = resolveRedirectStubCaptureTarget(file, root);
  return target ?? url;
}
