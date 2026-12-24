import { NATIVE_UI_FILE } from './pr-visual-native-surfaces.mjs';

const PROFILE_CAPTURE_FILE =
  /dynamic|profile|username|artist|lib\/social-icons\/|lib\/utils\/dsp-images\.ts$/i;

/**
 * Authenticated `/app/chat` capture is for visual chat/shell surfaces.
 * API handlers, server turn execution, and onboarding helpers share the
 * "chat" path token but are not the workspace chrome the fixture proves.
 * App Router `(shell)` is a route group, not chat chrome; real chat pages
 * under that group still match `/chat/i`. Native paths share the token and
 * stay on their own capture.
 */
export function isAuthenticatedChatUiChange(file) {
  if (NATIVE_UI_FILE.test(file)) return false;
  if (!/chat|shell/i.test(file)) return false;
  if (/onboarding/i.test(file)) return false;
  if (/^apps\/web\/(app\/api\/|lib\/)/.test(file)) return false;
  if (/\(shell\)/.test(file) && !/chat/i.test(file)) return false;
  return true;
}

export function isProfileCaptureFile(file) {
  if (NATIVE_UI_FILE.test(file)) return false;
  return (
    file === 'apps/web/components/molecules/FooterBranding.tsx' ||
    PROFILE_CAPTURE_FILE.test(file)
  );
}
