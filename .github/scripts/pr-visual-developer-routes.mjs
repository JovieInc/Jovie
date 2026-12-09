/** @type {Array<[Set<string>, string | string[]]>} */
export const DEVELOPER_CAPTURE_ROUTES = [
  [
    new Set(['apps/web/lib/api/v1/contract.ts']),
    ['/api-versioning', '/developers'],
  ],
  [new Set(['apps/web/app/(marketing)/developers/page.tsx']), '/developers'],
  [
    new Set([
      'apps/web/app/(marketing)/developers/agents/page.tsx',
      'apps/web/app/(marketing)/developers/agents/offers.json/route.ts',
      'apps/web/components/features/developers/AgentConnectorDocs.tsx',
    ]),
    '/developers/agents',
  ],
  [
    new Set(['apps/web/lib/agent-distribution/offers.ts']),
    ['/developers', '/developers/agents'],
  ],
];
