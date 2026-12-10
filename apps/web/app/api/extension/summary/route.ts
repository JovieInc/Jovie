import { getOptionalAuth } from '@/lib/auth/cached';
import {
  extensionPreflight,
  withExtensionResponse,
} from '@/lib/extensions/http';
import { sanitizeExtensionPageUrl } from '@/lib/extensions/page-url';
import { buildExtensionSummary } from '@/lib/extensions/summary';

export async function OPTIONS(request: Request) {
  return extensionPreflight(request, 'GET');
}

export async function GET(request: Request) {
  return withExtensionResponse(
    request,
    'GET',
    'Unable to load extension context right now.',
    async ({ json, error }) => {
      const params = new URL(request.url).searchParams;
      const rawPageUrl = params.get('url');
      if (!rawPageUrl) return error(400, 'Missing page URL');

      const pageUrl = sanitizeExtensionPageUrl(rawPageUrl);
      if (!pageUrl) return error(400, 'Invalid page URL');

      const { userId } = await getOptionalAuth();
      if (!userId) return error(401, 'Unauthorized');

      return json(
        await buildExtensionSummary({
          subject: userId,
          pageUrl,
          pageTitle: params.get('title'),
        })
      );
    }
  );
}
