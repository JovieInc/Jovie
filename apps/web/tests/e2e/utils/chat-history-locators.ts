/**
 * The essential-shell Suspense fallback also renders the chat title. Its
 * trigger is replaced when workspace data resolves, so keyboard interactions
 * must start in the committed frame. This does not wait for history prefetch.
 */
export const CHAT_HISTORY_TRIGGER =
  '[data-app-shell-frame="true"] [data-testid="chat-history-trigger"]';
