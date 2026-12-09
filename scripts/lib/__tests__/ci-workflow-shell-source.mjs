import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CI_SHELL_STEP =
  /^(?<indent> {8})run: (?<anchor>&[\w-]+ )?exec bash (?:--noprofile --norc -eo pipefail|-e) "\$GITHUB_WORKSPACE\/(?<script>\.github\/scripts\/(?:ci\/)?[\w-]+\.sh)"$/gm;
const CAPTURED_CI_SHELL_STEP =
  /^(?<indent> {10})bash --noprofile --norc -eo pipefail "\$GITHUB_WORKSPACE\/(?<script>\.github\/scripts\/(?:ci\/)?[\w-]+\.sh)"(?<capture> \|\| [\w_]+=\$\?)$/gm;

/**
 * Give existing shell and fixture assertions the behavior they exercised
 * when these step programs were embedded. Graph and size assertions should
 * read the original YAML, including the executable step declarations.
 * @param {string | URL} workflowPath
 */
export function readCiWorkflowShellSource(workflowPath) {
  const source = readFileSync(workflowPath, 'utf8');
  const filename =
    workflowPath instanceof URL ? fileURLToPath(workflowPath) : workflowPath;
  const root = resolve(dirname(filename), '../..');
  const expanded = source.replaceAll(CI_SHELL_STEP, (...parts) => {
    const { indent, anchor = '', script } = parts.at(-1);
    const file = readFileSync(resolve(root, script), 'utf8');
    const body = file.replace(/^#![^\n]*\n/, '').trimEnd();
    const lines = body
      .split('\n')
      .map(line => (line ? `${indent}  ${line}` : ''));
    return `${indent}run: ${anchor}|\n${lines.join('\n')}`;
  });
  // Capturing a child shell's failure still runs its guarded producers. Keep
  // its body visible to policy readers and preserve the child shell boundary.
  return expanded.replaceAll(CAPTURED_CI_SHELL_STEP, (...parts) => {
    const { indent, script, capture } = parts.at(-1);
    const body = readFileSync(resolve(root, script), 'utf8')
      .replace(/^#![^\n]*\n/, '')
      .trimEnd()
      .split('\n')
      .map(line => `${indent}${line}`)
      .join('\n');
    return `${indent}bash --noprofile --norc -eo pipefail <<'JOVIE_CI_SHELL_SOURCE'${capture}\n${body}\n${indent}JOVIE_CI_SHELL_SOURCE`;
  });
}
