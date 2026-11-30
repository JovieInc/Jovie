/** Start the two longest independent proofs in the existing pool. This stable
 * partition preserves every command object, argument and coverage output.
 * @template {Array<unknown>} T
 * @param {T[]} commands
 * @returns {T[]}
 */
export function prioritizeControlProofs(commands) {
  const first = commands.filter(
    ([, args]) =>
      Array.isArray(args) &&
      (args.includes('--coverage.include=lib/native-queue-eval.mjs') ||
        args.includes(
          '--test-coverage-include=scripts/lib/source-admission-policy.mjs'
        ))
  );
  return [...first, ...commands.filter(command => !first.includes(command))];
}
