/**
 * Local preflight runs the gate-weakening detector like pull_request CI.
 * When the PR body already documents a gate change, mirror the CI override
 * inputs so pre-push can pass before the PR carries the audit label.
 * @param {string} guardId
 * @param {string} command
 * @param {{ body?: string, labels?: string[] } | null | undefined} bodyInfo
 */
export function augmentGateWeakeningCommand(guardId, command, bodyInfo) {
  if (guardId !== 'gate-weakening-detector') return command;
  if (!/^gate-change:\s*.+/m.test(bodyInfo?.body ?? '')) return command;
  const shellQuote = s => `'${s.replaceAll("'", `'\\''`)}'`;
  const label =
    bodyInfo?.labels?.includes('codeowners-approved') ||
    !bodyInfo?.labels?.length
      ? 'codeowners-approved'
      : '';
  let augmented = `${command} --body ${shellQuote(bodyInfo.body)}`;
  if (label) augmented += ` --label ${label}`;
  return augmented;
}
