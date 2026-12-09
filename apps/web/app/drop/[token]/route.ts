import { LIBRARY_SHARE_DROP_ROUTE_PREFIX } from '@/lib/library-share/constants';

export async function GET(
  request: Request,
  { params }: { readonly params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const destination = new URL(request.url);
  destination.pathname = `${LIBRARY_SHARE_DROP_ROUTE_PREFIX}/${encodeURIComponent(token)}`;
  return Response.redirect(destination, 308);
}
