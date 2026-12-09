const stepNames = text =>
  [...textOf(text).matchAll(/^[\s-]*- name:\s*(.+)$/gm)].map(match =>
    match[1].trim().replace(/^['"]|['"]$/g, '')
  );

function textOf(value) {
  return value ?? '';
}

/** @param {{ sourceValidationPath: string, sourceValidationStepRenames?: Record<string, string> }} config @param {{ path: string, before: string | null, after: string | null }} file @param {(kind: string, detail: string) => void} add */
export function inspectSourceValidationStepRemovals(config, file, add) {
  if (file.path !== config.sourceValidationPath) return;
  const beforeSteps = stepNames(file.before);
  const afterSteps = stepNames(file.after);
  const renamed = config.sourceValidationStepRenames ?? {};
  const afterSet = new Set(afterSteps);
  for (const name of beforeSteps) {
    if (afterSet.has(name)) continue;
    const replacement = renamed[name];
    if (replacement && afterSet.has(replacement)) continue;
    add('source-validation-check-removed', name);
  }
}
