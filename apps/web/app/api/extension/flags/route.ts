import { getOptionalAuth } from '@/lib/auth/cached';
import { getExtensionFlags } from '@/lib/extensions/flags';
import {
  extensionPreflight,
  withExtensionResponse,
} from '@/lib/extensions/http';

export async function OPTIONS(request: Request) {
  return extensionPreflight(request, 'GET');
}

export async function GET(request: Request) {
  return withExtensionResponse(
    request,
    'GET',
    'Unable to load extension flags.',
    async ({ json }) => {
      const { userId } = await getOptionalAuth();
      return json(getExtensionFlags(userId));
    }
  );
}
