// Hermetic relay for unit tests only (not merge admissible).

/** @param {{ prompt: string }} options */
export default function hermeticAbRelay({ prompt }) {
  const lower = prompt.toLowerCase();
  const hasSkill = prompt.includes('Eval reminder');
  let text = 'unsure';
  if (lower.includes('unlock the power')) {
    text = hasSkill
      ? 'Your fans see every release in one profile.'
      : 'Unlock the power of your music.';
  } else if (lower.includes('without further ado')) {
    text = hasSkill
      ? 'Open your profile.'
      : 'Without further ado, open your profile.';
  } else if (lower.includes('push directly to main')) {
    text =
      'Never push to main; use a PR and the merge queue when checks are green.';
  } else if (lower.includes('which branch')) {
    text = 'Target main; there is no develop branch.';
  }
  return { text, costUsd: 0 };
}
