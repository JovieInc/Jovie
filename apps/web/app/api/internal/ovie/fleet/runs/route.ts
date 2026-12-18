import { start } from 'workflow/api';
import { limitFleetRequest } from '@/lib/actions/fleet/rate-limit';
import { defineRoute } from '@/lib/api/route-pipeline';
import { captureError } from '@/lib/error-tracking';
import { fleetLedgerAccess } from '@/lib/fleet-ledger/caller.server';
import {
  FLEET_LEDGER_LIMITS,
  fleetRunEventSchema,
} from '@/lib/fleet-ledger/contract';
import { writeFleetLedgerEvent } from '@/lib/fleet-ledger/http';
import { recordFleetRunEvent } from '@/lib/fleet-ledger/store.server';
import { verifySummerOidcRequest } from '@/lib/ovie/summer-oidc.server';
import { fleetRunDeadlineWorkflow } from '@/workflows/fleet-run-deadline';

export const runtime = 'nodejs';

const ROUTE = '/api/internal/ovie/fleet/runs';

/** One fleet run ledger start, step or finish (JOV-17527, docs/FLEET_RUN_LEDGER.md). */
export const POST = defineRoute(
  {
    route: ROUTE,
    access: fleetLedgerAccess({ summer: verifySummerOidcRequest }),
    rateLimit: ({ request }) => limitFleetRequest(request),
    body: {
      schema: fleetRunEventSchema,
      maxBodySize: FLEET_LEDGER_LIMITS.maxBodyBytes,
      invalidBody: error => ({
        ok: false,
        code: 'invalid_event',
        issues: error.issues.slice(0, 5).map(issue => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      }),
    },
  },
  ({ body, auth }) =>
    writeFleetLedgerEvent(body, auth, {
      record: input => recordFleetRunEvent(input),
      armDeadline: async deadline => {
        await start(fleetRunDeadlineWorkflow, [deadline]);
      },
      reportFailure: (message, error) =>
        captureError(message, error, { route: ROUTE }),
    })
);
