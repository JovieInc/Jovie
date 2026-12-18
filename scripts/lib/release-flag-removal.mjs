/**
 * Release-flag removal codemod (JOV-17470). Pure half of the stale-flag sweep:
 * inline a code flag's served value at every isCodeFlagEnabled('<NAME>') call,
 * fold the branches that become constant, drop the declaration and the ledger
 * entry. Anything it cannot prove safe comes back as a leftover, and the sweep
 * opens one repair job instead of a pull request.
 */
import ts from 'typescript';

const TRUE = '__RELEASE_FLAG_TRUE__';
const FALSE = '__RELEASE_FLAG_FALSE__';
const MAX_PASSES = 200;

function sentinel(node) {
  if (ts.isParenthesizedExpression(node)) return sentinel(node.expression);
  if (ts.isIdentifier(node)) {
    if (node.text === TRUE) return true;
    if (node.text === FALSE) return false;
  }
  return null;
}

const sentinelText = value => (value ? TRUE : FALSE);

function parse(text, fileName) {
  return ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
}

function applyEdit(text, edit) {
  return text.slice(0, edit.start) + edit.text + text.slice(edit.end);
}

function isStatementList(node) {
  return (
    ts.isBlock(node) ||
    ts.isSourceFile(node) ||
    ts.isCaseClause(node) ||
    ts.isDefaultClause(node) ||
    ts.isModuleBlock(node)
  );
}

function declaresLexically(block) {
  return block.statements.some(
    statement =>
      ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      (ts.isVariableStatement(statement) &&
        (statement.declarationList.flags & ts.NodeFlags.BlockScoped) !== 0)
  );
}

function terminates(statement) {
  if (!statement) return false;
  if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) {
    return true;
  }
  if (ts.isBlock(statement)) return terminates(statement.statements.at(-1));
  return false;
}

function innerText(source, block) {
  if (block.statements.length === 0) return '';
  return source.text
    .slice(block.statements[0].getStart(source), block.statements.at(-1).end)
    .trim();
}

function ifEdit(source, node, value) {
  const branch = value ? node.thenStatement : node.elseStatement;
  const parent = node.parent;
  if (!isStatementList(parent)) {
    if (ts.isIfStatement(parent) && parent.elseStatement === node && !branch) {
      return { start: parent.thenStatement.end, end: node.end, text: '' };
    }
    const text = branch ? branch.getText(source) : '{}';
    return { start: node.getStart(source), end: node.end, text };
  }
  let text = '';
  if (branch) {
    text =
      ts.isBlock(branch) && !declaresLexically(branch)
        ? innerText(source, branch)
        : branch.getText(source);
  }
  let end = node.end;
  const siblings = parent.statements;
  if (terminates(branch) && siblings.at(-1) !== node) {
    end = siblings.at(-1).end;
  }
  return { start: node.getStart(source), end, text };
}

function logicalEdit(source, node) {
  const op = node.operatorToken.kind;
  if (
    op !== ts.SyntaxKind.AmpersandAmpersandToken &&
    op !== ts.SyntaxKind.BarBarToken
  ) {
    return null;
  }
  const left = sentinel(node.left);
  if (left === null) return null;
  const keepRight = op === ts.SyntaxKind.AmpersandAmpersandToken ? left : !left;
  if (!keepRight) {
    return {
      start: node.getStart(source),
      end: node.end,
      text: sentinelText(left),
    };
  }
  const right = node.right.getText(source);
  const wrap =
    ts.isBinaryExpression(node.right) || ts.isConditionalExpression(node.right);
  return {
    start: node.getStart(source),
    end: node.end,
    text: wrap ? `(${right})` : right,
  };
}

function nextEdit(source) {
  let found = null;
  const visit = node => {
    if (found) return;
    if (
      ts.isParenthesizedExpression(node) &&
      ts.isIdentifier(node.expression) &&
      sentinel(node.expression) !== null
    ) {
      found = {
        start: node.getStart(source),
        end: node.end,
        text: node.expression.text,
      };
      return;
    }
    if (
      ts.isPrefixUnaryExpression(node) &&
      node.operator === ts.SyntaxKind.ExclamationToken
    ) {
      const value = sentinel(node.operand);
      if (value !== null) {
        found = {
          start: node.getStart(source),
          end: node.end,
          text: sentinelText(!value),
        };
        return;
      }
    }
    if (ts.isBinaryExpression(node)) {
      const edit = logicalEdit(source, node);
      if (edit) {
        found = edit;
        return;
      }
    }
    if (ts.isConditionalExpression(node)) {
      const value = sentinel(node.condition);
      if (value !== null) {
        const branch = value ? node.whenTrue : node.whenFalse;
        found = {
          start: node.getStart(source),
          end: node.end,
          text: branch.getText(source),
        };
        return;
      }
    }
    if (ts.isIfStatement(node)) {
      const value = sentinel(node.expression);
      if (value !== null) {
        found = ifEdit(source, node, value);
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function callEdits(source, flagName, value) {
  const edits = [];
  const visit = node => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'isCodeFlagEnabled' &&
      node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      node.arguments[0].text === flagName
    ) {
      edits.push({
        start: node.getStart(source),
        end: node.end,
        text: sentinelText(value),
      });
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return edits.sort((a, b) => b.start - a.start);
}

const SAFE_LITERAL_PARENTS = [
  ts.isReturnStatement,
  ts.isVariableDeclaration,
  ts.isPropertyAssignment,
  ts.isCallExpression,
  ts.isJsxExpression,
  ts.isArrowFunction,
];

function literalEdits(source) {
  const edits = [];
  const visit = node => {
    if (ts.isIdentifier(node) && sentinel(node) !== null) {
      if (SAFE_LITERAL_PARENTS.some(is => is(node.parent))) {
        edits.push({
          start: node.getStart(source),
          end: node.end,
          text: String(sentinel(node)),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return edits.sort((a, b) => b.start - a.start);
}

function dropUnusedImport(text, fileName) {
  const source = parse(text, fileName);
  let uses = 0;
  const count = node => {
    if (
      ts.isIdentifier(node) &&
      node.text === 'isCodeFlagEnabled' &&
      !ts.isImportSpecifier(node.parent)
    ) {
      uses += 1;
    }
    ts.forEachChild(node, count);
  };
  count(source);
  if (uses > 0) return text;
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const named = statement.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) continue;
    const specifier = named.elements.find(
      element => element.name.text === 'isCodeFlagEnabled'
    );
    if (!specifier) continue;
    if (named.elements.length === 1 && !statement.importClause.name) {
      const end =
        text[statement.end] === '\n' ? statement.end + 1 : statement.end;
      return applyEdit(text, {
        start: statement.getStart(source),
        end,
        text: '',
      });
    }
    const kept = named.elements
      .filter(element => element !== specifier)
      .map(element => element.getText(source));
    return applyEdit(text, {
      start: named.getStart(source),
      end: named.end,
      text: `{ ${kept.join(', ')} }`,
    });
  }
  return text;
}

/** Code references a removal would leave behind (comments are ignored). */
export function flagReferences(text, fileName, flagName) {
  const source = parse(text, fileName);
  const word = new RegExp(
    `(?:^|[^A-Z0-9_])(?:FEATURE_)?${flagName}(?:$|[^A-Z0-9_])`,
    'u'
  );
  const hits = [];
  const line = node =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const visit = node => {
    if (ts.isIdentifier(node) && sentinel(node) !== null) {
      hits.push(`line ${line(node)}: flag value the codemod could not fold`);
    } else if (
      (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
      word.test(node.text)
    ) {
      hits.push(`line ${line(node)}: reference to ${flagName}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

/**
 * @param {string} text
 * @param {string} fileName
 * @param {string} flagName
 * @param {boolean} value
 * @returns {{ text: string, changed: boolean, leftovers: string[] }}
 */
export function inlineCodeFlag(text, fileName, flagName, value) {
  let next = text;
  for (const edit of callEdits(parse(next, fileName), flagName, value)) {
    next = applyEdit(next, edit);
  }
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const edit = nextEdit(parse(next, fileName));
    if (!edit) break;
    next = applyEdit(next, edit);
  }
  for (const edit of literalEdits(parse(next, fileName))) {
    next = applyEdit(next, edit);
  }
  if (next !== text) next = dropUnusedImport(next, fileName);
  return {
    text: next,
    changed: next !== text,
    leftovers: flagReferences(next, fileName, flagName),
  };
}

/** Remove one key, and the comment lines directly above it, from CODE_FLAGS. */
export function removeCodeFlagDeclaration(text, flagName) {
  const lines = text.split('\n');
  const key = new RegExp(`^\\s+${flagName}:\\s*(?:true|false),\\s*$`, 'u');
  const index = lines.findIndex(line => key.test(line));
  if (index === -1) return null;
  let start = index;
  while (start > 0 && /^\s+\/\/.*$/u.test(lines[start - 1])) start -= 1;
  lines.splice(start, index - start + 1);
  return lines.join('\n');
}

/** Drop a flag's entry from the ledger. */
export function removeLedgerEntry(ledger, flagName) {
  return {
    ...ledger,
    flags: (ledger.flags ?? []).filter(flag => flag.name !== flagName),
  };
}
