import type { ExtensionSessionStatusResponse } from '@jovie/extension-contracts';
import { getOptionalAuth } from '@/lib/auth/cached';
import { getSessionContext } from '@/lib/auth/session';
import {
  extensionPreflight,
  isMissingExtensionSession,
  withExtensionResponse,
} from '@/lib/extensions/http';

const signedOut: ExtensionSessionStatusResponse = {
  signedIn: false,
  profile: null,
};

export async function OPTIONS(request: Request) {
  return extensionPreflight(request, 'GET');
}

export async function GET(request: Request) {
  return withExtensionResponse(
    request,
    'GET',
    'Unable to load extension session status.',
    async ({ json }) => {
      try {
        const { userId } = await getOptionalAuth();
        if (!userId) return json(signedOut);

        const { profile } = await getSessionContext({
          clerkUserId: userId,
          requireProfile: false,
        });

        const body: ExtensionSessionStatusResponse = {
          signedIn: true,
          profile: profile
            ? {
                id: profile.id,
                displayName:
                  profile.displayName ??
                  profile.username ??
                  profile.usernameNormalized ??
                  'Jovie',
                username: profile.username,
                avatarUrl: profile.avatarUrl,
              }
            : null,
        };
        return json(body);
      } catch (error) {
        if (!isMissingExtensionSession(error)) throw error;
        return json(signedOut);
      }
    }
  );
}
