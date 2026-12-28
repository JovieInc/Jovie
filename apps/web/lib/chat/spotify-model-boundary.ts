import {
  convertToModelMessages,
  getToolName,
  isToolUIPart,
  type UIMessage,
} from 'ai';
import { withoutSpotifyMetrics } from '@/lib/ai/spotify-metric-text';

export function artistSelectionModelOutput({ output }: { output: unknown }) {
  const confirmed =
    output != null &&
    typeof output === 'object' &&
    'action' in output &&
    output.action === 'spotify_artist_confirmed';
  return {
    type: 'json' as const,
    value: {
      action: confirmed
        ? 'spotify_artist_confirmed'
        : 'spotify_artist_unconfirmed',
    },
  };
}

export function modelHistory(messages: UIMessage[]) {
  const safe: UIMessage[] = messages.map(message => {
    if (message.role !== 'assistant') return message;
    return {
      ...message,
      parts: message.parts.map(part => {
        if (part.type === 'text') {
          return {
            ...part,
            text:
              withoutSpotifyMetrics(part.text) ??
              'Earlier platform metrics omitted.',
          };
        }
        if (!isToolUIPart(part) || part.state !== 'output-available')
          return part;
        const name = getToolName(part);
        if (name === 'confirmSpotifyArtist') {
          return { ...part, output: artistSelectionModelOutput(part).value };
        }
        if (name === 'writeWorldClassBio' || name === 'checkCanvasStatus') {
          const saved = JSON.stringify(part.output);
          if (
            saved &&
            (/"spotify(?:Popularity|Followers)"/.test(saved) ||
              withoutSpotifyMetrics(saved) !== saved)
          ) {
            return {
              ...part,
              output: { summary: 'Earlier platform metrics omitted.' },
            };
          }
        }
        return part;
      }),
    };
  });
  return convertToModelMessages(safe);
}
