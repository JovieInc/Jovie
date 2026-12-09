export const HELP_WIDTH = 84;
export const HELP_HINT =
  'Run `jovie --help` to see valid commands and options.';

export function optionTokens(argv: readonly string[]): readonly string[] {
  const end = argv.indexOf('--');
  return end < 0 ? argv : argv.slice(0, end);
}

export function wantsJson(
  flags: readonly string[],
  family: string | undefined,
  piped: boolean
): boolean {
  return (
    flags.includes('--json') ||
    flags.includes('--batch') ||
    ((family === 'link' || family === 'music') &&
      flags.some(flag => /^--input(?:=|$)/.test(flag))) ||
    (piped && !flags.includes('--text'))
  );
}

export function sentence(text: string): string {
  return `${text.trim().replace(/\.$/, '')}.`;
}

export function withFix(problem: string, fix: string): string {
  return `${sentence(problem)} ${sentence(fix)}`;
}

export function commandFailure(reason: string): string {
  return withFix(
    `Command failed: ${reason}`,
    'Rerun with `--debug` to see details'
  );
}

export function helpLines(text: string, indent = '  '): string {
  const lines: string[] = [];
  let line = indent;
  for (const word of text.split(/\s+/)) {
    const next = line === indent ? `${indent}${word}` : `${line} ${word}`;
    if (next.length > HELP_WIDTH && line !== indent) {
      lines.push(line);
      line = `${indent}${word}`;
    } else {
      line = next;
    }
  }
  return [...lines, line].join('\n');
}

export function helpRow(syntax: string, description: string): string {
  const column = 28;
  const indent = ' '.repeat(column);
  const wrapped = helpLines(description.replace(/\.$/, ''), indent);
  const label = `  ${syntax}`;
  return label.length < column
    ? `${label.padEnd(column)}${wrapped.slice(column)}`
    : `${helpLines(syntax)}\n${wrapped}`;
}

interface Output {
  write(chunk: string): unknown;
}

export function writeJson(output: Output, data: unknown): void {
  output.write(`${JSON.stringify(data)}\n`);
}
