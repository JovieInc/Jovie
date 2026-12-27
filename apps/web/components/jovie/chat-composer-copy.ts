/**
 * Shared product-voice copy and accessible names for the chat composer.
 * Keep loading skeleton, ChatInput defaults, and live surface in lockstep.
 */
export const CHAT_EMPTY_HINT = 'Ask Jovie anything';

/** Ovie door placeholder — founder talk door, not artist empty-chat copy. */
export const CHAT_COMPOSER_OVIE_EMPTY_PLACEHOLDER = 'Ask Ovie...';

/**
 * Default copy outside the first chat.
 */
export function composerPlaceholderForChatMode(
  chatMode: 'ov' | null | undefined
): string {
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
export const CHAT_COMPOSER_ATTACH_ARIA_LABEL = 'Attachment options';

/** Shared palette action for the existing supported-audio upload path. */
export const CHAT_COMPOSER_UPLOAD_AUDIO_LABEL = 'Upload audio';

/** Supported audio formats shown next to the audio-upload action. */
export const CHAT_COMPOSER_UPLOAD_AUDIO_HINT = 'MP3, WAV, FLAC, AAC';
