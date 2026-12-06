/**
 * Vocabulary helpers and house vocabulary rules for COPY_RULES (rules.ts), so
 * every copy gate enforces the words Jovie uses in place of common ones.
 */
import type { CopyRule } from './rules.ts';

/** Case-insensitive whole-word matcher for a list of words or phrases. */
export const words = (list: readonly string[]) =>
  new RegExp(`\\b(?:${list.join('|')})\\b`, 'i');

/** A release campaign is a launch, never a rollout or a drop. */
export const LAUNCH_VOCABULARY_RULE: CopyRule = {
  // Tim, Dec 5 2026: "use the word launch not rollout or drop". "Drop" stays
  // legal in its other senses: the drop in a track, drag and drop, drop-down,
  // a drop in streams. Customer voice keeps its own words.
  id: 'launch-vocabulary',
  category: 'format',
  severity: 'block',
  registers: [
    'jovie-marketing',
    'jovie-product-ui',
    'jovie-transactional',
    'jovie-persona',
    'founder-tim',
  ],
  pattern:
    /\broll(?:-|\s)?outs?\b|\brolling(?:-|\s)outs?\b|\broll(?:s|ed)\s+(?:it\s+|them\s+)?out\b|\b(?:new|next|your|our|my|their|this|latest|surprise|upcoming|merch|album|single|ep|release|music|weekly|friday)\s+drops?\b(?![-\s]?(?:down|off|zone|ship)|\s+(?:in|of)\b)|\bdrop\s+(?:day|date|week|night|time|schedule|calendar|plan)s?\b|\b(?:it|single|album|ep|track|song|record|video|release|music|mix)\s+drops\s+(?:on|this|next|today|tonight|tomorrow|soon|at|in|friday|monday|tuesday|wednesday|thursday|saturday|sunday)\b|\bdropping\s+(?:on|this|next|today|tonight|tomorrow|soon|friday|monday|tuesday|wednesday|thursday|saturday|sunday)\b|\b(?:just|finally)\s+dropped\b/i,
  message:
    'Say "launch", not "rollout" or "drop", for a release and its campaign.',
};
