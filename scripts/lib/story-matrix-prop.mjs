/**
 * Whether a story deliberately sets a matrix prop (args, JSX, or data-state) —
 * not a Tailwind `disabled:` variant or comment mention (JOV-6773, JOV-14425).
 */
export function storyExercisesMatrixProp(storySource, prop) {
  const text = storySource ?? '';
  if (new RegExp(`\\bargs\\s*:\\s*\\{[^}]*\\b${prop}\\b`, 's').test(text))
    return true;
  if (new RegExp(`\\b${prop}\\s*:\\s*(true|false|null)`).test(text))
    return true;
  if (new RegExp(`data-state=["']${prop}["']`).test(text)) return true;
  if (new RegExp(`\\b${prop}\\s*=\\s*\\{?(true|false)`).test(text)) return true;
  if (new RegExp(`<[^>]+\\b${prop}\\b`).test(text)) return true;
  return false;
}
