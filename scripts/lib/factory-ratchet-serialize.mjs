/** One entry per line so the registry stays reviewable and under the PR size cap. */
function lines(items, indent) {
  return (items ?? [])
    .map(item => `${indent}${JSON.stringify(item)}`)
    .join(',\n');
}

export function serializeRegistry(registry) {
  return `{
  "schema": ${JSON.stringify(registry.schema)},
  "updatedAt": ${JSON.stringify(registry.updatedAt)},
  "comment": ${JSON.stringify(registry.comment ?? '')},
  "selfEdit": ${JSON.stringify(registry.selfEdit ?? 'forbidden')},
  "swarm": ${JSON.stringify(registry.swarm ?? 'held')},
  "missOptions": ${JSON.stringify(registry.missOptions ?? [])},
  "redFlagThreshold": ${JSON.stringify(registry.redFlagThreshold ?? null)},
  "entries": [
${lines(registry.entries, '    ')}
  ],
  "initiatives": [
${lines(registry.initiatives, '    ')}
  ]
}
`;
}

export function serializeEmit(emit) {
  return `{
  "schema": ${JSON.stringify(emit.schema)},
  "emittedAt": ${JSON.stringify(emit.emittedAt)},
  "registryPath": ${JSON.stringify(emit.registryPath)},
  "namedMetrics": [
${lines(emit.namedMetrics, '    ')}
  ],
  "costMetrics": [
${lines(emit.costMetrics, '    ')}
  ],
  "board": [
${lines(emit.board, '    ')}
  ],
  "ratchetCount": ${JSON.stringify(emit.ratchetCount)},
  "ratchetForecasts": [
${lines(emit.ratchetForecasts, '    ')}
  ],
  "initiatives": [
${lines(emit.initiatives, '    ')}
  ],
  "missOptions": ${JSON.stringify(emit.missOptions ?? [])},
  "redFlagThreshold": ${JSON.stringify(emit.redFlagThreshold ?? null)},
  "ovie": {
    "schema": ${JSON.stringify(emit.ovie?.schema)},
    "metrics": [
${lines(emit.ovie?.metrics, '      ')}
    ],
    "initiatives": [
${lines(emit.ovie?.initiatives, '      ')}
    ]
  }
}
`;
}
