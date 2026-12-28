import type { PersistedToolEvent } from '@/lib/chat/tool-events';
import { detectLinkForReview } from '@/lib/utils/platform-detection';
import { type DetectedIntent, IntentCategory } from '../types';
import type { CRUDHandler, CRUDResult } from './types';

export const UNSUPPORTED_LINK_MESSAGE =
  "I can't add that link yet. Open Jovie on the web to check and confirm the website.";

export const WEBSITE_REVIEW_MESSAGE =
  'Review the website, then choose Add to check it and put it on your page.';

export function websiteProposal(
  intent: DetectedIntent | null,
  profileId: string | null,
  requestId: string
): PersistedToolEvent | null {
  if (!profileId || intent?.category !== IntentCategory.LINK_ADD) return null;
  const { url } = intent.extractedData;
  if (!url) return null;
  const link = detectLinkForReview(url);
  if (!link.isValid || link.platform.id !== 'website') return null;
  return {
    schemaVersion: 2,
    toolCallId: `website:${requestId}`,
    toolName: 'proposeSocialLink',
    state: 'succeeded',
    uiHint: 'artifact',
    input: { url },
    output: { success: true, ...link },
  };
}

export const linkAddHandler: CRUDHandler = {
  async handle(intent: DetectedIntent): Promise<CRUDResult> {
    const { platform, url } = intent.extractedData;

    if (url) {
      const detected = detectLinkForReview(url);
      if (!detected.isValid || detected.platform.id === 'website') {
        // Answered, not failed: retrying the same link can't change it.
        return {
          success: true,
          message: detected.isValid
            ? UNSUPPORTED_LINK_MESSAGE
            : `I couldn't add that link. ${detected.error ?? 'Check the address and send it again.'}`,
        };
      }

      return {
        success: true,
        message: 'Open Jovie on the web to add that link.',
        clientAction: 'propose_social_link',
        data: { platform: platform || '', url },
      };
    }

    if (platform) {
      return {
        success: true,
        message: `To add your ${platform} link, please paste the URL.`,
        clientAction: 'prompt_link_url',
        data: { platform },
      };
    }

    return {
      success: false,
      message:
        'Which platform would you like to add? (e.g., Instagram, Spotify, TikTok)',
    };
  },
};
