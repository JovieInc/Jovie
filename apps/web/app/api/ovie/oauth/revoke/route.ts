import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute, publicAccess } from '@/lib/api/route-pipeline';
import { OvieOAuthStorageUnavailableError } from '@/lib/ovie/mcp/oauth-grant-store';
import { getDurableOvieOAuthIssuer } from '@/lib/ovie/mcp/oauth-server';

export const dynamic = 'force-dynamic';
const revocationParams = z.object({
  token: z.string(),
  client_id: z.string(),
});

export const POST = defineRoute(
  { route: '/api/ovie/oauth/revoke', access: publicAccess() },
  async ({ request }): Promise<NextResponse> => {
    const contentType = request.headers.get('content-type') ?? '';
    const params = revocationParams.safeParse(
      contentType.includes('application/x-www-form-urlencoded')
        ? Object.fromEntries(new URLSearchParams(await request.text()))
        : await request.json().catch(() => undefined)
    );
    if (!params.success) {
      return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
    }

    try {
      await getDurableOvieOAuthIssuer().revokeRefreshToken({
        refreshToken: params.data.token,
        clientId: params.data.client_id,
      });
      // RFC 7009 does not disclose whether the supplied token was active.
      return NextResponse.json({});
    } catch (error) {
      if (error instanceof OvieOAuthStorageUnavailableError) {
        return NextResponse.json(
          { error: 'temporarily_unavailable' },
          { status: 503 }
        );
      }
      throw error;
    }
  }
);
