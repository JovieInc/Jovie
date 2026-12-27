/**
 * Chat pieces that the empty `/app/chat` capture never shows. Each one is
 * pictured from its own story, so a change to it can be seen (JOV-17949).
 */
const CHAT_STORIES = [
  ['components/ChatFilm', 'jovie-chatfilm--default'],
  ['components/ChatPitchCard', 'jovie-chatpitchcard--multi-platform'],
  ['components/ChatWelcomePage', 'jovie-chatwelcomepage--live'],
];

export function registerChatStoryRoutes(storyRoutes) {
  for (const [file, id] of CHAT_STORIES) {
    const route = `/iframe.html?id=${id}&viewMode=story`;
    storyRoutes.set(`apps/web/components/jovie/${file}.tsx`, route);
  }
}
