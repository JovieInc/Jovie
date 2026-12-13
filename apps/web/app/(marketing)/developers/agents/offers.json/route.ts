import { MARKETPLACE_OFFERS } from '@/lib/agent-distribution/offers';

export const dynamic = 'force-static';

export function GET() {
  return Response.json(MARKETPLACE_OFFERS);
}
