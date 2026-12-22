import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import path from 'node:path';
import { resolvePackageJson } from './resolve-package-json.mjs';

const HASH_SUFFIX = /-[0-9a-f]{12,40}$/i;
const SHARP_ALIAS = /^sharp-[0-9a-f]{12,40}$/i;
// Packages whose hashed aliases get their missing dependencies copied in.
const HYDRATED_ALIAS_PACKAGES = new Set(['@vercel/oidc']);

export function isOptionalRuntimePackageUnavailable(error) {
  return (
    error?.code === 'MODULE_NOT_FOUND' ||
    (error instanceof Error &&
      error.message.startsWith('Unable to find package.json for '))
  );
}

function isPathInside(candidatePath, parentPath) {
  const relativePath = path.relative(parentPath, candidatePath);
  return (
    relativePath === '' ||
    (!relativePath.startsWith('..') && !path.isAbsolute(relativePath))
  );
}

/**
 * Turbopack externalizes some packages under hashed aliases in
 * `.next/node_modules` that symlink into pnpm's store. Materializing an alias
 * copies the package without its store siblings, so a dependency it requires
 * at load time is missing at boot. These helpers copy those dependencies into
 * the alias's own node_modules inside the standalone tree.
 */
export function createAliasHydration({
  require,
  appNodeModulesRoot,
  workspaceNodeModulesRoot,
  appNextNodeModulesRoot,
  standaloneOutputRoot,
  standaloneNextNodeModulesRoot,
}) {
  function copyPackageToNodeModulesRoot(
    packageName,
    destinationNodeModulesRoot,
    resolveFrom,
    copiedPackages
  ) {
    const destination = path.join(
      destinationNodeModulesRoot,
      ...packageName.split('/')
    );
    const copyKey = `${destinationNodeModulesRoot}:${packageName}`;
    if (copiedPackages.has(copyKey)) return;

    const packageJsonPath = resolvePackageJson(require, packageName, [
      resolveFrom,
      appNodeModulesRoot,
      workspaceNodeModulesRoot,
      path.dirname(require.resolve('next/package.json')),
    ]);
    const packageRoot = path.dirname(packageJsonPath);
    const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));

    rmSync(destination, { force: true, recursive: true });
    mkdirSync(path.dirname(destination), { recursive: true });
    cpSync(packageRoot, destination, { recursive: true, dereference: true });
    copiedPackages.add(copyKey);

    hydratePackageDependencies(
      destination,
      packageJson,
      copiedPackages,
      packageRoot
    );
  }

  function hydratePackageDependencies(
    packageRoot,
    packageJson = JSON.parse(
      readFileSync(path.join(packageRoot, 'package.json'), 'utf8')
    ),
    copiedPackages = new Set(),
    resolveFrom = packageRoot
  ) {
    const destinationNodeModulesRoot = path.join(packageRoot, 'node_modules');

    for (const dependencyName of Object.keys(packageJson.dependencies ?? {})) {
      copyPackageToNodeModulesRoot(
        dependencyName,
        destinationNodeModulesRoot,
        resolveFrom,
        copiedPackages
      );
    }

    for (const dependencyName of Object.keys(
      packageJson.optionalDependencies ?? {}
    )) {
      try {
        copyPackageToNodeModulesRoot(
          dependencyName,
          destinationNodeModulesRoot,
          resolveFrom,
          copiedPackages
        );
      } catch (error) {
        if (!isOptionalRuntimePackageUnavailable(error)) {
          throw error;
        }
      }
    }
  }

  function hydrateSharpAliases() {
    if (!existsSync(standaloneNextNodeModulesRoot)) return 0;

    let hydrated = 0;
    const copiedPackages = new Set();
    for (const entry of readdirSync(standaloneNextNodeModulesRoot, {
      withFileTypes: true,
    })) {
      if (!entry.isDirectory() || !SHARP_ALIAS.test(entry.name)) {
        continue;
      }

      const packageRoot = path.join(standaloneNextNodeModulesRoot, entry.name);
      const packageJsonPath = path.join(packageRoot, 'package.json');
      if (!existsSync(packageJsonPath)) continue;

      const realSharpPackageJsonPath = resolvePackageJson(require, 'sharp', [
        appNodeModulesRoot,
        workspaceNodeModulesRoot,
        path.dirname(require.resolve('next/package.json')),
      ]);
      const realSharpPackageRoot = path.dirname(realSharpPackageJsonPath);
      const realSharpPackageJson = JSON.parse(
        readFileSync(realSharpPackageJsonPath, 'utf8')
      );

      hydratePackageDependencies(
        packageRoot,
        realSharpPackageJson,
        copiedPackages,
        realSharpPackageRoot
      );
      hydrated += 1;
    }

    if (hydrated > 0) {
      console.log(
        `Hydrated runtime dependencies for ${hydrated} hashed sharp standalone alias(es).`
      );
    }
    return hydrated;
  }

  // Node-style lookup from a real (pnpm store) package root. It ignores the
  // package's exports map, which may not expose package.json.
  function findPackageRoot(packageName, fromDir, stopDir) {
    let currentDir = fromDir;
    for (;;) {
      const candidate = path.join(
        currentDir,
        'node_modules',
        ...packageName.split('/')
      );
      if (existsSync(path.join(candidate, 'package.json'))) return candidate;
      const parentDir = path.dirname(currentDir);
      if (parentDir === currentDir) return null;
      if (stopDir && !isPathInside(parentDir, stopDir)) return null;
      currentDir = parentDir;
    }
  }

  // Copies each dependency of the real package that the standalone copy
  // cannot already resolve (resolution confined to the standalone tree, so
  // the build checkout never counts), then recurses.
  function hydrateMissingDependencies(
    destinationRoot,
    realPackageRoot,
    copied
  ) {
    const packageJson = JSON.parse(
      readFileSync(path.join(realPackageRoot, 'package.json'), 'utf8')
    );
    const dependencies = [
      ...Object.keys(packageJson.dependencies ?? {}).map(name => [name, false]),
      ...Object.keys(packageJson.optionalDependencies ?? {}).map(name => [
        name,
        true,
      ]),
    ];
    let copiedCount = 0;
    for (const [name, optional] of dependencies) {
      // pnpm links a dependency into its dependent's store folder; follow
      // the link so the dependency's own siblings resolve, not hoisted ones.
      const linkedDependency = findPackageRoot(name, realPackageRoot);
      const realDependency = linkedDependency && realpathSync(linkedDependency);
      if (!realDependency) {
        if (optional) continue;
        throw new Error(
          `Unable to find ${name}, a dependency of ${packageJson.name}, from ${realPackageRoot}`
        );
      }
      // Node does not check versions either: only a dependency it cannot
      // find at all breaks boot, so leave anything resolvable alone.
      if (findPackageRoot(name, destinationRoot, standaloneOutputRoot)) {
        continue;
      }
      const destination = path.join(
        destinationRoot,
        'node_modules',
        ...name.split('/')
      );
      if (copied.has(destination)) continue;
      rmSync(destination, { force: true, recursive: true });
      mkdirSync(path.dirname(destination), { recursive: true });
      cpSync(realDependency, destination, {
        recursive: true,
        dereference: true,
      });
      copied.add(destination);
      copiedCount +=
        1 + hydrateMissingDependencies(destination, realDependency, copied);
    }
    return copiedCount;
  }

  function listHashedAliases() {
    if (!existsSync(standaloneNextNodeModulesRoot)) return [];
    const aliases = [];
    for (const entry of readdirSync(standaloneNextNodeModulesRoot, {
      withFileTypes: true,
    })) {
      if (entry.name.startsWith('@') && entry.isDirectory()) {
        const scopeDir = path.join(standaloneNextNodeModulesRoot, entry.name);
        for (const scoped of readdirSync(scopeDir)) {
          aliases.push(`${entry.name}/${scoped}`);
        }
        continue;
      }
      aliases.push(entry.name);
    }
    return aliases.filter(name => HASH_SUFFIX.test(name));
  }

  /**
   * Gives hashed aliases of HYDRATED_ALIAS_PACKAGES the dependencies they
   * cannot resolve inside the standalone tree, copied from the alias's real
   * pnpm store location so versions match. @vercel/oidc 3.8+ requires
   * @vercel/cli-exec at load time, which broke boot (JOV-17307). Other
   * aliases with missing dependencies are reported, not copied: hydrating
   * them all adds about 450 MB. Sharp keeps its dedicated hydration above.
   */
  function hydrateHashedAliasDependencies() {
    let aliases = 0;
    let packages = 0;
    const copied = new Set();
    const unhydrated = [];
    for (const aliasName of listHashedAliases()) {
      if (SHARP_ALIAS.test(aliasName)) continue;
      const aliasRoot = path.join(standaloneNextNodeModulesRoot, aliasName);
      const sourceAlias = path.join(appNextNodeModulesRoot, aliasName);
      if (!existsSync(path.join(aliasRoot, 'package.json'))) continue;
      if (!existsSync(sourceAlias)) continue;
      const realPackageRoot = realpathSync(sourceAlias);
      const packageName = aliasName.replace(HASH_SUFFIX, '');
      if (!HYDRATED_ALIAS_PACKAGES.has(packageName)) {
        const { dependencies = {} } = JSON.parse(
          readFileSync(path.join(realPackageRoot, 'package.json'), 'utf8')
        );
        const missing = Object.keys(dependencies).filter(
          name => !findPackageRoot(name, aliasRoot, standaloneOutputRoot)
        );
        if (missing.length > 0) {
          unhydrated.push(`${aliasName} (${missing.length} missing)`);
        }
        continue;
      }
      const count = hydrateMissingDependencies(
        aliasRoot,
        realPackageRoot,
        copied
      );
      if (count > 0) {
        aliases += 1;
        packages += count;
      }
    }
    if (aliases > 0) {
      console.log(
        `Hydrated ${packages} missing runtime package(s) for ${aliases} hashed Turbopack alias(es).`
      );
    }
    if (unhydrated.length > 0) {
      console.warn(
        `⚠️  Hashed alias(es) with missing dependencies, not hydrated (they fail only if loaded): ${unhydrated.join(', ')}`
      );
    }
    return aliases;
  }

  return { hydrateSharpAliases, hydrateHashedAliasDependencies };
}
