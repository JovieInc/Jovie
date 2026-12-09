import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Follow local runtime imports on the server side of each page's module graph.
const sourceExtension = /\.[cm]?[jt]sx?$/;

// Existing optional imports on main when the guard was introduced (JOV-12987).
const existingOptionalImports = new Set([
  'app/[username]/page.tsx @/components/features/ask-jovie/AskJovieWidget AskJovieWidget',
  'app/[username]/page.tsx @/components/features/profile/UnfazedProfileClient UnfazedProfileClient',
  'app/[username]/page.tsx @/features/profile/DesktopQrOverlayClient DesktopQrOverlayClient',
  'app/[username]/page.tsx @/features/profile/ProfileViewTracker ProfileViewTracker',
  'app/[username]/page.tsx @/features/tracking/JoviePixel JoviePixel',
  'app/[username]/page.tsx @/features/tracking/MetaPixel MetaPixel',
  'app/[username]/page.tsx @/features/tracking/SignupFunnelBeacon SignupFunnelBeacon',
  'app/app/(shell)/releases/[releaseId]/tasks/ReleaseTasksRoute.tsx @/components/features/dashboard/tasks/TasksUpgradeInterstitial ReleasePlanUpgradeInterstitial',
  'app/app/(shell)/settings/connectors/SettingsIntegrationsPage.tsx @/components/features/feedback/PageErrorState PageErrorState',
  'components/features/admin/layout/AdminPage.tsx ./AdminRouteViews AdminRouteViews',
  'components/features/admin/layout/AdminPage.tsx @/components/organisms/WorkspaceTabsSurface WorkspaceTabsSurface',
  'components/features/admin/layout/AdminPage.tsx @/components/organisms/table/molecules/PageToolbar PageToolbar',
  'components/features/pricing/MarketingPricingPlans.tsx ./LockedPlanPrice LockedPlanPrice',
  'components/homepage/HomepageEditorial.tsx @/components/features/waitlist/WaitlistRoleForm WaitlistRoleForm',
  'components/marketing/NumberedSection.tsx ./FeatureAccordion FeatureAccordion',
  'components/marketing/artist-profile/ArtistProfileHowItWorks.tsx ./ArtistProfileClaimPreview ArtistProfileClaimPreview',
]);

function hasClientDirective(source) {
  for (const statement of source.statements) {
    if (
      !ts.isExpressionStatement(statement) ||
      !ts.isStringLiteral(statement.expression)
    ) {
      break;
    }
    if (statement.expression.text === 'use client') return true;
  }
  return false;
}

function runtimeEdge(statement) {
  if (
    !statement.moduleSpecifier ||
    !ts.isStringLiteral(statement.moduleSpecifier)
  )
    return false;
  if (ts.isImportDeclaration(statement)) {
    const clause = statement.importClause;
    if (clause?.isTypeOnly) return false;
    const bindings = clause?.namedBindings;
    return (
      !bindings ||
      clause.name ||
      !ts.isNamedImports(bindings) ||
      bindings.elements.some(element => !element.isTypeOnly)
    );
  }
  return (
    ts.isExportDeclaration(statement) &&
    !statement.isTypeOnly &&
    (!statement.exportClause ||
      !ts.isNamedExports(statement.exportClause) ||
      statement.exportClause.elements.some(element => !element.isTypeOnly))
  );
}

// A conditional-only JSX use is the source-level signal for an optional slot.
// The build-based budget is still the authority on actual route bytes.
function conditionalJsxBindings(source) {
  const conditional = new Set();
  const unconditional = new Set();
  function visit(node, guarded) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (ts.isIdentifier(node.tagName)) {
        (guarded ? conditional : unconditional).add(node.tagName.text);
      }
    }
    ts.forEachChild(node, child => {
      const branch =
        (ts.isConditionalExpression(node) && child !== node.condition) ||
        (ts.isIfStatement(node) && child !== node.expression) ||
        (ts.isBinaryExpression(node) &&
          child === node.right &&
          [
            ts.SyntaxKind.AmpersandAmpersandToken,
            ts.SyntaxKind.BarBarToken,
            ts.SyntaxKind.QuestionQuestionToken,
          ].includes(node.operatorToken.kind));
      visit(child, guarded || branch);
    });
  }
  visit(source, false);
  return name => conditional.has(name) && !unconditional.has(name);
}

function importedBindings(clause) {
  if (!clause) return [];
  const bindings = clause.name ? [[clause.name.text, 'default']] : [];
  if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
    for (const element of clause.namedBindings.elements) {
      if (!element.isTypeOnly)
        bindings.push([
          element.name.text,
          (element.propertyName ?? element.name).text,
        ]);
    }
  }
  return bindings;
}

export function findSharedShellClientImports(webRoot) {
  const configFile = join(webRoot, 'tsconfig.json');
  const config = ts.readConfigFile(configFile, ts.sys.readFile);
  if (config.error)
    throw new Error(
      ts.flattenDiagnosticMessageText(config.error.messageText, '\n')
    );
  const { options } = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    webRoot
  );
  const cache = ts.createModuleResolutionCache(webRoot, file => file, options);
  const modules = new Map();
  const appRoot = join(webRoot, 'app');
  const pages = readdirSync(appRoot, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name === 'page.tsx')
    .map(entry => join(entry.parentPath, entry.name))
    .sort();

  function readModule(file) {
    if (modules.has(file)) return modules.get(file);
    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true
    );
    const client = hasClientDirective(source);
    const edges = client
      ? []
      : source.statements.filter(runtimeEdge).flatMap(statement => {
          const specifier = statement.moduleSpecifier.text;
          if (!specifier.startsWith('.') && !specifier.startsWith('@/'))
            return [];
          const target = ts.resolveModuleName(
            specifier,
            file,
            options,
            ts.sys,
            cache
          ).resolvedModule?.resolvedFileName;
          if (
            !target?.startsWith(webRoot + sep) ||
            !sourceExtension.test(target) ||
            target.endsWith('.d.ts')
          )
            return [];
          return [{ statement, target }];
        });
    const module = { source, client, edges, pages: new Set() };
    modules.set(file, module);
    return module;
  }

  function resolvesToClient(file, name, seen = new Set()) {
    const key = JSON.stringify([file, name]);
    if (seen.has(key)) return false;
    seen.add(key);
    const { client, edges } = readModule(file);
    return (
      client ||
      edges.some(({ statement, target }) => {
        if (!ts.isExportDeclaration(statement)) return false;
        if (!statement.exportClause)
          return name !== 'default' && resolvesToClient(target, name, seen);
        if (!ts.isNamedExports(statement.exportClause)) return false;
        return statement.exportClause.elements.some(
          element =>
            !element.isTypeOnly &&
            element.name.text === name &&
            resolvesToClient(
              target,
              (element.propertyName ?? element.name).text,
              seen
            )
        );
      })
    );
  }

  for (const page of pages) {
    const pending = [page];
    while (pending.length) {
      const module = readModule(pending.pop());
      if (module.client || module.pages.has(page)) continue;
      module.pages.add(page);
      for (const { target } of module.edges) pending.push(target);
    }
  }

  const violations = [];
  for (const [file, { source, edges, pages: consumers }] of modules) {
    if (consumers.size < 2 || !/\.[jt]sx$/.test(file)) continue;
    const isConditional = conditionalJsxBindings(source);
    for (const { statement, target } of edges) {
      if (!ts.isImportDeclaration(statement)) continue;
      for (const [binding, name] of importedBindings(statement.importClause)) {
        if (!isConditional(binding) || !resolvesToClient(target, name))
          continue;
        violations.push({
          file: relative(webRoot, file),
          line:
            source.getLineAndCharacterOfPosition(statement.getStart(source))
              .line + 1,
          binding,
          specifier: statement.moduleSpecifier.text,
          pages: [...consumers].map(page => relative(webRoot, page)).sort(),
        });
      }
    }
  }
  return violations;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const violations = findSharedShellClientImports(root).filter(
    ({ file, specifier, binding }) =>
      !existingOptionalImports.has([file, specifier, binding].join(' '))
  );
  for (const { file, line, binding, specifier, pages } of violations) {
    console.error(
      `${file}:${line}: ${binding} from "${specifier}" is rendered conditionally by a server component shared by ${pages.length} pages (including ${pages.slice(0, 2).join(', ')}). Import it directly in the pages that render it and pass the rendered element into the shell.`
    );
  }
  if (violations.length) process.exitCode = 1;
  else console.log('Shared shell client import check passed.');
}
