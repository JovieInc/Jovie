import { detectPlatform } from '@/lib/utils/platform-detection';
import type { DetectedIntent } from '../types';
import type { CRUDHandler, CRUDResult } from './types';

/** The one refusal for a link no Jovie page can hold: a website, shop or course. */
export const UNSUPPORTED_LINK_MESSAGE =
  "I can't add that link yet. Jovie pages only take social and music links for now.";

export const linkAddHandler: CRUDHandler = {
  async handle(intent: DetectedIntent): Promise<CRUDResult> {
    const { platform, url } = intent.extractedData;

    if (url) {
      const detected = detectPlatform(url);
      if (!detected.isValid) {
        // Answered, not failed: retrying the same link can't change it.
        return {
          success: true,
          message:
            detected.platform.id === 'website'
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
