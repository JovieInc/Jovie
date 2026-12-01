import { NextResponse } from 'next/server';
import { loadGoldenPathFunnel } from '@/lib/ovie/certifications/golden-path-funnel.server';
import {
  readCompanyStateCache,
  readLiveCompanyBlocker,
} from '@/lib/ovie/company-state.server';
import { authorizeSummerControl } from '@/lib/ovie/control';
import type { CompanyBlocker } from '@/lib/ovie/home/company-blocker';
import { joinHomeBlockerWithProdCert } from '@/lib/ovie/home/join-prod-cert';
import { resolveOviePrincipal } from '@/lib/ovie/mcp/principal';
import { isPublicSignupClosed } from '@/lib/waitlist/public-signup-gate';

export const runtime = 'nodejs';

const headers = { 'Cache-Control': 'private, no-store' } as const;

async function withProdCertJoin(
  blocker: CompanyBlocker | null
): Promise<CompanyBlocker | null> {
  try {
    return joinHomeBlockerWithProdCert(blocker, await loadGoldenPathFunnel());
  } catch {
    // Prod-cert is a presentation join only; never fail Home when the ledger
    // or live build read is unavailable.
    return blocker;
  }
}

/**
 * The revenue blocker Ovie Home leads with, read from the cached company
 * snapshot (zero third-party calls on the company-state path). When checkout
 * cone evidence is only unknown but production Golden Path names claim as the
 * live stranger bottleneck, Home joins to that cert surface (JOV-11623).
 * Summer's brief still reads the raw company-state blocker from
 * `/api/internal/ovie/summer-company/state`. `blocker: null` with a snapshot
 * means nothing is blocking revenue. With no cached snapshot, Home reads the
 * same sources live (never publishing); only a failed live read is a 503, so
 * Home never shows "clear" on no data.
 */
export async function GET(request: Request): Promise<NextResponse> {
  let principal;
  try {
    principal = await resolveOviePrincipal(request);
  } catch {
    return NextResponse.json(
      { error: 'home_blocker_unavailable' },
      { status: 503, headers }
    );
  }
  const gate = authorizeSummerControl(principal);
  if (!gate.ok) {
    return NextResponse.json(
      { error: 'forbidden' },
      { status: gate.status, headers }
    );
  }

  try {
    const publicSignupClosed = isPublicSignupClosed();
    const readback = await readCompanyStateCache({ track: false });
    if (!readback) {
      const live = await readLiveCompanyBlocker();
      return NextResponse.json(
        {
          ...live,
          blocker: await withProdCertJoin(live.blocker),
          publicSignupClosed,
        },
        { headers }
      );
    }
    return NextResponse.json(
      {
        blocker: await withProdCertJoin(readback.answer.blocker),
        generatedAt: readback.snapshot.generatedAt,
        publicSignupClosed,
      },
      { headers }
    );
  } catch {
    return NextResponse.json(
      { error: 'home_blocker_unavailable' },
      { status: 503, headers }
    );
  }
}
