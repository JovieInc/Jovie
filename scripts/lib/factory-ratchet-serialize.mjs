/** One entry per line so the registry stays reviewable and under the PR size cap. */
export function serializeRegistry(registry) {
  const entries = (registry.entries ?? [])
    .map(entry => `    ${JSON.stringify(entry)}`)
    .join(',\n');
  return `{
  "schema": ${JSON.stringify(registry.schema)},
  "updatedAt": ${JSON.stringify(registry.updatedAt)},
  "comment": ${JSON.stringify(registry.comment ?? '')},
  "entries": [
${entries}
  ]
}
`;
}

export function serializeEmit(emit) {
  const named = (emit.namedMetrics ?? [])
    .map(entry => `    ${JSON.stringify(entry)}`)
    .join(',\n');
  const ovie = (emit.ovie?.metrics ?? [])
    .map(entry => `      ${JSON.stringify(entry)}`)
    .join(',\n');
  return `{
  "schema": ${JSON.stringify(emit.schema)},
  "emittedAt": ${JSON.stringify(emit.emittedAt)},
  "registryPath": ${JSON.stringify(emit.registryPath)},
  "namedMetrics": [
${named}
  ],
  "ratchetCount": ${JSON.stringify(emit.ratchetCount)},
  "ovie": {
    "schema": ${JSON.stringify(emit.ovie?.schema)},
    "metrics": [
${ovie}
    ]
  }
}
`;
}
