import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const schema = 'jovie-agent-identity-registry/v1';
const publicFields = {
  name: identity => identity.name,
  kind: identity => identity.kind,
  owner: identity => identity.owner,
  status: identity => identity.status,
  'mesh.registered': identity => identity.mesh?.registered,
  'mesh.senderKind': identity => identity.mesh?.senderKind,
  'sharing.status': identity => identity.sharing?.status,
  'sharing.fix': identity => identity.sharing?.fix,
};

function validRegistry(registry) {
  const identities = registry?.identities;
  return (
    registry?.schema === schema &&
    identities &&
    typeof identities === 'object' &&
    !Array.isArray(identities) &&
    Object.keys(identities).length > 0 &&
    Object.entries(identities).every(
      ([id, identity]) =>
        /^[a-z][a-z0-9-]*$/.test(id) &&
        ['name', 'kind', 'owner', 'status'].every(
          field =>
            typeof identity?.[field] === 'string' && identity[field].trim()
        ) &&
        typeof identity.mesh?.registered === 'boolean'
    )
  );
}

export function compareAgentIdentityRegistries(canonical, redacted) {
  if (!validRegistry(canonical)) return ['Ops source is missing or invalid'];
  if (!validRegistry(redacted))
    return ['Jovie projection is missing or invalid'];

  const drift = [];
  const ids = [
    ...new Set([
      ...Object.keys(canonical.identities),
      ...Object.keys(redacted.identities),
    ]),
  ].sort();
  for (const id of ids) {
    if (!Object.hasOwn(canonical.identities, id)) {
      drift.push(`${id}: absent from Ops`);
      continue;
    }
    if (!Object.hasOwn(redacted.identities, id)) {
      drift.push(`${id}: absent from Jovie projection`);
      continue;
    }
    for (const [field, read] of Object.entries(publicFields)) {
      if (
        !isDeepStrictEqual(
          read(canonical.identities[id]),
          read(redacted.identities[id])
        )
      ) {
        drift.push(`${id}: ${field} differs`);
      }
    }
  }
  return drift;
}

function main() {
  const file = process.argv[2];
  if (!file || process.argv.length !== 3) {
    console.error(
      'Usage: node scripts/agent-identity-parity.mjs <Ops registry JSON path or ->'
    );
    process.exitCode = 1;
    return;
  }

  let drift;
  try {
    const canonical = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8'));
    const redacted = JSON.parse(
      readFileSync(
        new URL('../canon/agent-identities.json', import.meta.url),
        'utf8'
      )
    );
    drift = compareAgentIdentityRegistries(canonical, redacted);
  } catch {
    // Parsing errors may quote private contents.
    drift = ['could not read or parse registry inputs'];
  }
  if (drift.length) {
    console.error(
      drift.map(finding => `[identity-parity] ${finding}`).join('\n')
    );
    process.exitCode = 1;
    return;
  }
  console.log('[identity-parity] Ops and Jovie public identity fields agree');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
