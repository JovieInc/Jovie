import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

function readSource(root, source) {
  if (
    typeof source !== 'string' ||
    !/^apps\/[\w/.-]+\.(?:swift|tsx?)$/.test(source) ||
    source.split('/').includes('..')
  )
    return '';
  const file = path.join(root, source);
  if (!existsSync(file) || !statSync(file).isFile()) return '';
  return readFileSync(file, 'utf8').replace(
    /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
    ''
  );
}

export function checkPrimaryFocus({ root, registry }) {
  const findings = [];
  const section = registry.primaryFocus;
  if (!section?.targets || !section?.routes?.length) {
    findings.push({
      kind: 'primary-focus',
      detail:
        'registry.primaryFocus must declare targets and routes (JOV-16975)',
    });
    return findings;
  }
  const resolverSource = readSource(
    root,
    'apps/web/lib/app-shell/primary-focus-registry.ts'
  );
  if (!resolverSource) {
    findings.push({
      kind: 'primary-focus',
      detail: 'missing apps/web/lib/app-shell/primary-focus-registry.ts',
    });
    return findings;
  }
  for (const [targetId, meta] of Object.entries(section.targets)) {
    const owner = meta?.owner;
    const source = readSource(root, owner);
    if (
      !source ||
      !source.includes('data-primary-focus-target') ||
      !source.includes(targetId)
    ) {
      findings.push({
        kind: 'primary-focus',
        detail: `${owner ?? targetId} must expose data-primary-focus-target="${targetId}"`,
      });
    }
    if (!resolverSource.includes(targetId)) {
      findings.push({
        kind: 'primary-focus',
        detail: `primary-focus-registry.ts must reference target ${targetId}`,
      });
    }
  }
  for (const route of section.routes) {
    const targetId = route?.primaryFocusTarget;
    if (
      typeof targetId !== 'string' ||
      !section.targets[targetId] ||
      !resolverSource.includes(targetId)
    ) {
      findings.push({
        kind: 'primary-focus',
        detail: `route ${route?.path ?? '?'} declares invalid primaryFocusTarget`,
      });
    }
  }
  return findings;
}
