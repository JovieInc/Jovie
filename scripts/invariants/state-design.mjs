// A customer-visible state names its design (JOV-17949).
//
// The page check in screen-registry.mjs reads route files, so a state inside a
// component ("Confirm it's you" in the sidebar, Dec 26 2026) shipped with no
// design and nothing noticed. This one reads the changed components.
//
// Finds: JSX shown only in a failed, waiting, empty, limited, ended or offline
// condition, and wording maps keyed by a status type.
// Passes when it uses a shared state component, or names its approved design in
// a comment beside it: `design: <name>`, from docs/design-system/states.json or
// layouts.json.
//
// A ratchet with no saved list: each changed file is compared with the base
// commit. States that were already there, moved or reworded pass; a file may not
// gain one. It cannot tell whether a state looks right.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const STATES = 'docs/design-system/states.json';
const LAYOUTS = 'docs/design-system/layouts.json';
const SCOPE = /^apps\/web\/(?:app|components)\/.+\.tsx$/;
// Never seen by a customer: internal tools, previews, tests and stories.
const INTERNAL =
  /\/(?:admin|dev|exp|demo|renders|hud|ovie|ov|investor[\w-]*|playground)\/|\.(?:test|spec|stories|fixture)\.tsx$|\/__tests__\//;
const SHARED = new Set([
  'StateNotice',
  'EmptyState',
  'TableEmptyState',
  'FormStatus',
]);
const CONDITION =
  /error|fail|empty|pending|expired|invalid|offline|locked|blocked|denied|unavailable|missing|not_?found|paused|exhaust|past_?due|trial|lapsed|disconnect|quota|limit|cancel|reject|held|waitlist|stale|processing|importing|syncing|unverified|\b\w*(?:status|state|stage|phase)\b\s*===?|\.length\s*===?\s*0|!\w[\w.?]*\.length/i;
const STATUS_MAP = /Record<[^>]*(?:status|state|stage|phase|reason)/i;
const COPY_ATTRIBUTE =
  /^(?:title|heading|headline|label|description|body|message|text|detail|copy|subtitle)$/i;
const NAMED = /\bdesign:\s*([a-z][\w-]*)/g;

const requireFromHere = createRequire(import.meta.url);
/** @type {typeof import('typescript')} */
let ts;

/** Words a person reads in a node. Two-word button swaps ("Saving…") are not a state. */
function readsAsState(node) {
  let found = false;
  const sentence = text =>
    /[A-Za-z]{2}/.test(text) && text.trim().split(/\s+/).length > 2;
  const visit = child => {
    if (found) return;
    if (ts.isJsxText(child)) found = sentence(child.text);
    else if (ts.isStringLiteralLike(child) || ts.isTemplateExpression(child)) {
      const parent = child.parent;
      const named =
        ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent)
          ? COPY_ATTRIBUTE.test(parent.name.getText())
          : ts.isJsxExpression(parent)
            ? !ts.isJsxAttribute(parent.parent) ||
              COPY_ATTRIBUTE.test(parent.parent.name.getText())
            : false;
      found = named && sentence(child.getText().slice(1, -1));
    }
    if (!found) ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

function readsAsMap(node) {
  let found = false;
  const visit = child => {
    if (
      ts.isStringLiteralLike(child) &&
      /^[A-Z]/.test(child.text) &&
      child.text.trim().split(/\s+/).length > 2
    )
      found = true;
    if (!found) ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/** Every undesigned state in one component's source, in reading order. */
export function findUndesignedStates(path, source, designs) {
  ts ??= requireFromHere('typescript');
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const found = [];
  const issues = [];

  const line = node =>
    file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const usesShared = node => {
    let shared = false;
    const visit = child => {
      if (
        (ts.isJsxSelfClosingElement(child) || ts.isJsxOpeningElement(child)) &&
        SHARED.has(child.tagName.getText())
      )
        shared = true;
      if (!shared) ts.forEachChild(child, visit);
    };
    visit(node);
    return shared;
  };
  const namesDesign = node => {
    const names = [...node.getFullText().matchAll(NAMED)].map(m => m[1]);
    for (const name of names) {
      if (!designs.has(name))
        issues.push(`${path}:${line(node)} names unknown design "${name}"`);
    }
    return names.length > 0;
  };
  const add = (node, condition) => {
    if (usesShared(node) || namesDesign(node)) return;
    found.push({
      line: line(node),
      condition: condition.replace(/\s+/g, ' ').trim(),
    });
  };

  const visit = node => {
    if (
      ts.isConditionalExpression(node) &&
      CONDITION.test(node.condition.getText()) &&
      readsAsState(node.whenTrue)
    )
      add(node.whenTrue, node.condition.getText());
    else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      CONDITION.test(node.left.getText()) &&
      readsAsState(node.right)
    )
      add(node.right, node.left.getText());
    else if (
      ts.isIfStatement(node) &&
      CONDITION.test(node.expression.getText()) &&
      readsAsState(node.thenStatement)
    )
      add(node.thenStatement, node.expression.getText());
    else if (ts.isCaseClause(node) && readsAsState(node))
      add(node, `case ${node.expression.getText()}`);
    else if (
      ts.isVariableStatement(node) &&
      node.declarationList.declarations.some(
        d =>
          d.type &&
          STATUS_MAP.test(d.type.getText()) &&
          d.initializer &&
          readsAsMap(d.initializer)
      )
    )
      add(node, node.declarationList.declarations[0].name.getText());
    if (
      (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
      node.tagName.getText() === 'StateNotice'
    ) {
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute)) continue;
        const value = attribute.initializer;
        if (
          attribute.name.getText() === 'state' &&
          value &&
          ts.isStringLiteral(value) &&
          !designs.has(value.text)
        )
          issues.push(
            `${path}:${line(node)} names unknown design "${value.text}"`
          );
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { found, issues };
}

function readDesigns(read, exists, issues) {
  const designs = new Set(Object.keys(JSON.parse(read(LAYOUTS))));
  for (const [name, design] of Object.entries(JSON.parse(read(STATES)))) {
    if (
      !/^docs\/[\w./-]+\.(?:png|jpe?g|webp)$/.test(design?.picture ?? '') ||
      design.picture.split('/').includes('..') ||
      !exists(design.picture) ||
      !design.approvedBy?.trim() ||
      !Number.isFinite(Date.parse(design.approvedAt))
    )
      issues.push(
        `${STATES}: "${name}" needs its approved picture, who and when`
      );
    else designs.add(name);
  }
  return designs;
}

export function auditStateDesign({ repoRoot, baseSha, changedFiles }) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  const at = path => resolve(repoRoot, path);
  const issues = [];
  const designs = readDesigns(
    path => readFileSync(at(path), 'utf8'),
    path => existsSync(at(path)),
    issues
  );
  const base = git('merge-base', baseSha, 'HEAD').trim();
  const before = path => {
    try {
      return git('show', `${base}:${path}`);
    } catch {
      return null;
    }
  };

  const paths = [...new Set(changedFiles.map(file => file.path))].filter(
    path => SCOPE.test(path) && !INTERNAL.test(path)
  );
  // Conditions that left another changed file, so moving a state is not new debt.
  const spare = new Map();
  const grown = [];
  for (const path of paths) {
    const old = before(path);
    const was = old ? findUndesignedStates(path, old, designs).found : [];
    const now = existsSync(at(path))
      ? findUndesignedStates(path, readFileSync(at(path), 'utf8'), designs)
      : { found: [], issues: [] };
    issues.push(...now.issues);
    const left = was.map(state => state.condition);
    const added = now.found.filter(state => {
      const index = left.indexOf(state.condition);
      if (index >= 0) left.splice(index, 1);
      return index < 0;
    });
    const growth = now.found.length - was.length;
    if (growth > 0) grown.push({ path, added, growth });
    else
      for (const condition of left)
        spare.set(condition, (spare.get(condition) ?? 0) + 1);
  }
  for (const { path, added, growth } of grown) {
    let budget = added.length - growth;
    for (const { line, condition } of added) {
      const moved = spare.get(condition) ?? 0;
      if (moved > 0) spare.set(condition, moved - 1);
      else if (budget > 0) budget -= 1;
      else
        issues.push(
          `${path}:${line} adds a state with no design (${condition.slice(0, 80)})`
        );
    }
  }
  if (issues.length)
    issues.push(
      `Show a state with StateNotice, or name its approved design beside it: {/* design: <name> */}. Designs: ${[...designs].join(', ')}. A new look goes to Tim first, then into ${STATES}. This check cannot tell whether a state looks right.`
    );
  return issues;
}
