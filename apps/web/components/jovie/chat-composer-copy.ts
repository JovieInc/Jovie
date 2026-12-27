/**
 * Shared product-voice copy and accessible names for the chat composer.
 * Keep loading skeleton, ChatInput defaults, and live surface in lockstep.
 */
/** Ovie door placeholder — founder talk door, not artist empty-chat copy. */
export const CHAT_COMPOSER_OVIE_EMPTY_PLACEHOLDER = 'Ask Ovie...';

/** First chat after setup, until they write: the one thing worth asking. */
export const CHAT_COMPOSER_WELCOME_PLACEHOLDER =
  'What are you putting out next?';

/**
 * Artist empty chat has no placeholder (JOV-5319). Ovie keeps its door copy.
 */
export function composerPlaceholderForChatMode(
  chatMode: 'ov' | null | undefined,
  isWelcome = false
): string {
  if (isWelcome) return CHAT_COMPOSER_WELCOME_PLACEHOLDER;
  return chatMode === 'ov' ? CHAT_COMPOSER_OVIE_EMPTY_PLACEHOLDER : '';
}

/** Form region accessible name (Title Case product UI). */
export const CHAT_COMPOSER_FORM_ARIA_LABEL =
  'Compose A Message — Type / For Skills And References';

/** Textarea accessible name (Title Case product UI). */
export const CHAT_COMPOSER_INPUT_ARIA_LABEL = 'Chat Message Input';

/** Shell primary-focus registration for the composer textarea (JOV-16975). */
export const CHAT_COMPOSER_PRIMARY_FOCUS_PROPS = {
  'data-primary-focus-target': 'chat-composer-input',
} as const;

/** Primary send control accessible name. */
export const CHAT_COMPOSER_SEND_ARIA_LABEL = 'Send message';

/** Stop-generation control accessible name. */
export const CHAT_COMPOSER_STOP_ARIA_LABEL = 'Stop generating';

/** Attach menu trigger accessible name. */
export const CHAT_COMPOSER_ADD_FILES_LABEL = 'Add files';
export const CHAT_COMPOSER_ATTACH_ARIA_LABEL = 'Add files and more';

/** Shared palette action for the existing supported-audio upload path. */
export const CHAT_COMPOSER_UPLOAD_AUDIO_LABEL = 'Upload audio';

/** Supported audio formats shown next to the audio-upload action. */
export const CHAT_COMPOSER_UPLOAD_AUDIO_HINT = 'MP3, WAV, FLAC, AAC';
