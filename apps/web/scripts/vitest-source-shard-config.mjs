import { isAbsolute, relative, resolve } from 'node:path';

/** Upper bound for unique test files per hosted Aff worker partition. */
export const VITEST_SOURCE_MAX_FILES_PER_SHARD = 150;

const object = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function sourceRelativePath(root, file) {
  if (typeof file !== 'string' || !isAbsolute(file)) {
    throw new Error('Source test candidates must use absolute file paths.');
  }
  const path = relative(root, file);
  if (
    !path ||
    isAbsolute(path) ||
    path === '..' ||
    path.startsWith('../') ||
    /[\\\0\r\n]/u.test(path) ||
    resolve(root, path) !== file
  ) {
    throw new Error(`Source test candidate is outside its root: ${file}`);
  }
  return path;
}

export function literalTestGlob(file) {
  return file.replace(/[()[\]{}*?!+@|]/gu, '\\$&');
}

function checkSelectionShape(test, root, label) {
  if (
    (test.root !== undefined && resolve(test.root) !== root) ||
    (test.dir !== undefined && resolve(root, test.dir) !== root) ||
    (test.includeSource !== undefined && test.includeSource.length > 0) ||
    test.typecheck?.enabled ||
    test.browser?.enabled ||
    test.experimental?.recordDependencies
  ) {
    throw new Error(`Unsupported source test selection in ${label}.`);
  }
}

/** Narrow native, already-globbed candidates without changing test behavior. */
export function sourceShardConfig(original, manifest) {
  if (
    !object(original) ||
    !object(original.test) ||
    !object(manifest) ||
    manifest.version !== 1 ||
    typeof manifest.root !== 'string' ||
    !isAbsolute(manifest.root) ||
    !Array.isArray(manifest.selected)
  ) {
    throw new Error('Unsupported source Vitest config or candidate manifest.');
  }
  const root = manifest.root;
  const test = original.test;
  // Vitest concatenates root and project include arrays. A parent include
  // would widen every selected project, so require the current inline shape.
  if (
    resolve(original.root ?? root) !== root ||
    (test.include !== undefined && test.include.length > 0) ||
    !Array.isArray(test.projects) ||
    test.projects.length === 0
  ) {
    throw new Error('Source prepartitioning requires named inline projects.');
  }
  checkSelectionShape(test, root, 'root config');
  const selected = new Map();
  for (const record of manifest.selected) {
    if (
      !object(record) ||
      typeof record.projectName !== 'string' ||
      !record.projectName
    ) {
      throw new Error('Source test candidates must name their project.');
    }
    const file = sourceRelativePath(root, record.file);
    const files = selected.get(record.projectName) ?? new Set();
    if (files.has(file)) throw new Error('Duplicate source test candidate.');
    files.add(file);
    selected.set(record.projectName, files);
  }
  const names = new Set();
  const projects = test.projects.map(project => {
    if (
      !object(project) ||
      project.extends !== true ||
      !object(project.test) ||
      typeof project.test.name !== 'string' ||
      !project.test.name ||
      names.has(project.test.name) ||
      (project.root !== undefined && resolve(project.root) !== root)
    ) {
      throw new Error('Unsupported or duplicate source Vitest project.');
    }
    const name = project.test.name;
    names.add(name);
    checkSelectionShape(project.test, root, `project ${name}`);
    return {
      ...project,
      test: {
        ...project.test,
        include: [...(selected.get(name) ?? [])].sort().map(literalTestGlob),
      },
    };
  });
  for (const name of selected.keys()) {
    if (!names.has(name))
      throw new Error(`Unknown source test project: ${name}`);
  }
  return { ...original, test: { ...test, projects } };
}
