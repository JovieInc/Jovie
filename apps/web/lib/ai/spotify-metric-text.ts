const SPOTIFY_METRIC =
  /(?:\d[\d,.]{0,20}[km]?\s+(?:Spotify followers|followers on Spotify)|Spotify[^\n]{0,60}\d[\d,.]{0,20}[km]?\s+followers|Spotify (?:followers|popularity(?: score)?)\s*:\s*\d)/i;

export function withoutSpotifyMetrics(text: string | null): string | null {
  if (!text || !SPOTIFY_METRIC.test(text)) return text;
  return (
    text
      .split(/(?<=[.!?])\s+|\n+/)
      .filter(sentence => !SPOTIFY_METRIC.test(sentence))
      .join(' ')
      .trim() || null
  );
}
