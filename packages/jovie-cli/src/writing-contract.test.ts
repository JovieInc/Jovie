import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { type CliDependencies, runCli } from './cli.js';
import { COMMANDS } from './commands.js';
import { HELP_WIDTH } from './writing-contract.js';

const NOISE = /\b(?:oops|please note|successfully|welcome to)\b|[!\u001b]/i;
const displays = [
  ['--fleet'],
  ...COMMANDS.map(command => [...command.path, '--fleet']),
  ...['mcp', 'init', 'skill', 'mesh'].map(command => [command, '--fleet']),
];

async function invoke(
  args: string[],
  isTTY = true,
  dependencies: CliDependencies = {}
) {
  let stdout = '';
  let stderr = '';
  const fetchImpl = vi.fn(async () => {
    throw new Error('Unexpected network call in the writing contract test');
  });
  const exit = await runCli(args, {
    fetchImpl,
    stdout: { isTTY, write: line => (stdout += line) },
    stderr: { write: line => (stderr += line) },
    ...dependencies,
  });
  expect(fetchImpl).not.toHaveBeenCalled();
  return { exit, stdout, stderr };
}

describe('CLI writing contract', () => {
  it.each(displays.map(args => [args]))(
    'keeps %j help readable',
    async args => {
      const help = await invoke([...args, '--help']);
      expect(help.exit).toBe(0);
      expect(help.stderr).toBe('');
      expect(help.stdout).toMatch(/^Usage: jovie /);
      expect(help.stdout).not.toMatch(NOISE);
      for (const line of help.stdout.split('\n')) {
        expect(line.length, line).toBeLessThanOrEqual(HELP_WIDTH);
        expect(line).toBe(line.trimEnd());
      }
      const json = await invoke([...args, '--help', '--json']);
      expect(json.exit).toBe(0);
      expect(json.stderr).toBe('');
      expect(JSON.parse(json.stdout).content.trimEnd()).toBe(
        help.stdout.trimEnd()
      );
      expect(json.stdout.trimEnd()).not.toContain('\n');
    }
  );

  it.each(displays.map(args => [args]))(
    'keeps %j usage diagnostics actionable and on the right stream',
    async args => {
      const text = await invoke([...args, '--unknown-test-flag']);
      const internal = COMMANDS.some(
        command => command.internal && command.path[0] === args[0]
      );
      expect(text.exit).toBe(internal ? 3 : 2);
      expect(text.stdout).toBe('');
      expect(text.stderr).toBe(
        'Unknown option --unknown-test-flag. Run `jovie --help` to see valid commands and options.\n'
      );
      expect(text.stderr).not.toMatch(NOISE);
      const json = await invoke([...args, '--unknown-test-flag', '--json']);
      expect(json.exit).toBe(text.exit);
      expect(json.stderr).toBe('');
      expect(JSON.parse(json.stdout)).toEqual({
        error: { code: 'USAGE_ERROR', message: text.stderr.trim() },
      });
    }
  );

  it('uses JSON in pipes and preserves text when requested', async () => {
    const piped = await invoke(['--version'], false);
    const text = await invoke(['--version', '--text'], false);
    expect(piped).toEqual({
      exit: 0,
      stdout: `${JSON.stringify({ version: text.stdout.trim() })}\n`,
      stderr: '',
    });
    expect(await invoke(['--version', '--text', '--json'], false)).toEqual(
      piped
    );
    const error = await invoke(['artist', 'get'], false);
    expect(error.exit).toBe(2);
    expect(error.stderr).toBe('');
    expect(JSON.parse(error.stdout)).toEqual({
      error: {
        code: 'USAGE_ERROR',
        message:
          'Missing argument <username>. Run `jovie artist get <username>` with a value.',
      },
    });
  });

  it('wraps fetched text without changing its contents', async () => {
    const content = '# Example\n\nUse `jovie link`.\n';
    const result = await invoke(['docs', 'llms', '--json'], true, {
      fetchImpl: async () => new Response(content),
    });
    expect(result).toEqual({
      exit: 0,
      stdout: `${JSON.stringify({ content })}\n`,
      stderr: '',
    });
  });

  it('reports a batch startup failure as JSON even with --text', async () => {
    const result = await invoke(['link', '--batch', '--text'], true, {
      stdin: Readable.from('\n'),
    });
    expect(result.exit).toBe(2);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({
      error: {
        code: 'USAGE_ERROR',
        message: 'Batch input is empty. Provide one value per line.',
      },
    });
  });

  it('keeps a link request error actionable without changing its machine codes', async () => {
    const fixture: CliDependencies = {
      fetchImpl: async () =>
        Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 }),
    };
    const args = ['link', 'USRC17607839'];
    const text = await invoke(args, true, fixture);
    expect(text).toEqual({
      exit: 12,
      stdout: '',
      stderr: 'No release matches that input. Check the ISRC, UPC, or URL.\n',
    });
    const machine = await invoke(args, false, fixture);
    expect(machine.exit).toBe(text.exit);
    expect(machine.stderr).toBe('');
    expect(JSON.parse(machine.stdout)).toMatchObject({
      error: {
        code: 'REQUEST_FAILED',
        apiCode: 'NOT_FOUND',
        status: 404,
        message: text.stderr.trim(),
      },
    });
  });
});
