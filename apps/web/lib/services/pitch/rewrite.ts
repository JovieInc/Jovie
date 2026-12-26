import { REWRITE_LIMIT } from './sheet';

export function reserveRewrite(count: number) {
  return count >= REWRITE_LIMIT ? null : count + 1;
}

export const framing = [
  'Hi there!',
  'Thanks for listening.',
  'I’d love to hear what you think.',
  'Would you give it a listen?',
  'Thanks for taking the time to listen.',
];
function sentences(text: string) {
  return text
    .split(/(?<=[.!?。！？])\s+|\n+/u)
    .map(line => line.trim())
    .filter(Boolean);
}

// A second model judging the first would cost another request and still
// permit fabricated claims. Keep factual sentences intact, including negation.
export function assertGroundedRewrite(source: string, result: string) {
  const facts = new Set(sentences(source));
  const lines = sentences(result);
  if (
    !lines.some(line => facts.has(line)) ||
    lines.some(line => !facts.has(line) && !framing.includes(line))
  ) {
    throw new Error('Unsupported pitch claim');
  }
}
