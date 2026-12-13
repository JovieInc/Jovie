import { DEFAULT_BASE_URL } from './client.js';
import { COMMANDS, type CommandSpec } from './commands.js';
import { LINK_HELP } from './link.js';
import { MESH_USAGE } from './mesh-usage.js';

/** `jovie --help` and `--help --json`; kept out of `cli.ts` for the size ratchet. */
export function usage(
  showFleet: boolean,
  env: NodeJS.ProcessEnv = process.env
): string {
  const showOperator = Boolean(env.FLEET_AUDIT_READ_TOKEN);
  const showMesh = showFleet || Boolean(env.JOVIE_MESH_TOKEN);
  const width = 28;
  const line = (name: string, summary: string) =>
    name.length < width
      ? `  ${name.padEnd(width)} ${summary}`
      : `  ${name}\n  ${''.padEnd(width)} ${summary}`;
  const row = (command: CommandSpec) =>
    line(
      [
        ...(command.alias ? [command.alias] : command.path),
        ...(command.arg ? [`<${command.arg.name}>`] : []),
        ...(command.flags ?? [])
          .filter(flag => flag.required || flag.boolean)
          .map(flag =>
            flag.boolean ? `[--${flag.name}]` : `--${flag.name} <text>`
          ),
      ].join(' '),
      command.summary
    );
  // Operator commands (fleet audit) and the agent mesh are for company agents.
  // Artists' agents see only the public product surface unless asked.
  const lines = COMMANDS.filter(
    command =>
      !command.internal && (!command.operator || showFleet || showOperator)
  ).map(row);
  const internal = showFleet
    ? `\nInternal fleet (operators only; needs a scoped JOVIE_WORKER_TOKEN):\n${COMMANDS.filter(
        command => command.internal
      )
        .map(row)
        .join('\n')}\n`
    : '';
  return `Usage: jovie <command> [options]

Jovie for agents: make music smart links, extract public creator data, create
artist profiles from Spotify, and read public artist data.
No login or API key is needed for public commands. Every command supports --json.

Commands:
${lines.join('\n')}
${line('mcp', 'Run as an MCP server over stdio (same tools as above)')}
${line('init', 'Install the Jovie skill into Claude, Codex, OpenClaw, Hermes')}
${line('skill', 'Print the Jovie SKILL.md')}
${line('help', 'Show this help')}
${internal}${showMesh ? `\n${MESH_USAGE}\n` : ''}
Options:
  --base-url <url>       Compatible Jovie deployment origin (default: ${DEFAULT_BASE_URL})
  --json                 Emit compact JSON; text resources use {"content":"..."}
  --full                 Fetch /llms-full.txt (only with docs llms)
  --fleet                With --help, also list company operator and mesh commands
  --dir <path>           Skills directory for init (default: every installed agent)
  --debug                Print error details (stack and cause) to stderr
  -h, --help             Show this help
  -v, --version          Show the installed CLI version

Environment:
${showFleet || showOperator ? '  FLEET_AUDIT_READ_TOKEN  Read token for jovie audit (FLEET_AUDIT_URL overrides jovie-fleet-audit worker)\n' : ''}  JOVIE_TIMEOUT_MS       Request deadline in ms, retries included (default 30000)

Batch mode (link, music resolve): --batch reads stdin, --input <file> reads a file;
  one JSON line per input in input order. Duplicates share one request, 3 run at
  once (--concurrency 1-8), and a 429 pauses the batch for its Retry-After.

${LINK_HELP}
  jovie creator lookup https://www.youtube.com/@creator --json
  jovie creator lookup youtube:@creator --json
  jovie profile create https://open.spotify.com/artist/<id> --json
  jovie artist get <username> --json
  npx -y @jovie/cli mcp
`;
}
