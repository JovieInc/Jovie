// Fleet run ledger (JOV-17527): a machine-to-machine ingest route, its caller
// auth, contract, store and schema. JSON and SQL only, no markup and no
// rendering consumer; the PGlite store suite and route tests prove behavior.
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const FLEET_LEDGER_FILES = [
  'apps/web/app/api/internal/ovie/fleet/runs/route.ts',
  'apps/web/lib/db/schema/fleet-runs.ts',
  'apps/web/lib/fleet-ledger/caller.server.ts',
  'apps/web/lib/fleet-ledger/contract.ts',
  'apps/web/lib/fleet-ledger/http.ts',
  'apps/web/lib/fleet-ledger/store.server.ts',
];
