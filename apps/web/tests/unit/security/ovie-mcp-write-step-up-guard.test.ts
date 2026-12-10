import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guard: the Ovie MCP door authorizes write tools by scope only, so a plain
 * admin browser session could reach Linear, view publishing, and gbrain writes
 * without a passkey step-up. Every tool call must pass assertOvieMcpStepUp,
 * and only the shared dispatch may consume the authorization surface.
 */
const ROOT = process.cwd();

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

const sourceFilesWithoutTests = [
  ...sourceFiles(join(ROOT, 'app')),
  ...sourceFiles(join(ROOT, 'lib')),
].filter(file => !file.includes('.test.'));

function callersOf(symbol: string): string[] {
  return sourceFilesWithoutTests
    .filter(file => readFileSync(file, 'utf8').includes(`${symbol}(`))
    .map(file => relative(ROOT, file))
    .sort();
}

describe('Ovie MCP write step-up', () => {
  it('gates tool calls through the shared step-up after scope authorization', () => {
    const tools = readFileSync(join(ROOT, 'lib/ovie/mcp/tools.ts'), 'utf8');
    const authorized = tools.indexOf('authorizeOvieMcpTool(principal, name)');
    const steppedUp = tools.indexOf('assertOvieMcpStepUp(principal, name)');

    expect(authorized).toBeGreaterThan(-1);
    expect(steppedUp).toBeGreaterThan(authorized);
  });

  it('keeps the shared dispatch the only consumer of tool authorization', () => {
    expect(callersOf('authorizeOvieMcpTool')).toEqual([
      'lib/ovie/mcp/authorize.ts',
      'lib/ovie/mcp/tools.ts',
    ]);
  });

  it('keeps the shared dispatch the only way a door calls a tool', () => {
    expect(callersOf('callOvieMcpTool')).toEqual([
      'lib/ovie/mcp/handler.ts',
      'lib/ovie/mcp/tools.ts',
    ]);
  });

  it('keeps the OAuth issuance door on the privileged admin gate', () => {
    const source = readFileSync(
      join(ROOT, 'app/api/ovie/oauth/authorize/route.ts'),
      'utf8'
    );

    expect(source).toMatch(
      /requireOvieApiAccess\(\{\s*privileged:\s*true\s*\}\)/
    );
  });
});
