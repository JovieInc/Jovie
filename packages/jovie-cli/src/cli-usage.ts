import { DEFAULT_BASE_URL } from './client.js';
import { COMMANDS, type CommandSpec, findCommand } from './commands.js';
import { LINK_HELP, linkAlias } from './link.js';
import { MESH_USAGE } from './mesh-usage.js';
import { helpLines, helpRow } from './writing-contract.js';

const GLOBAL_OPTIONS = [
  ['--base-url <url>', `Use a Jovie deployment (default: ${DEFAULT_BASE_URL})`],
  ['--json', 'Write compact JSON to stdout'],
  ['--text', 'Keep text output when stdout is piped'],
  ['--debug', 'Show error details on stderr'],
  ['-h, --help', 'Show help'],
  ['-v, --version', 'Show the installed version'],
] as const;

const SHORTCUTS = [
  ['mcp', 'Serve MCP over stdin and stdout'],
  ['init', 'Install the Jovie skill for your agents'],
  ['skill', 'Print the Jovie skill'],
  ['help', 'Show help'],
] as const;

function summary(command: CommandSpec): string {
  return command.help ?? command.summary.split('. ')[0];
}

function invocation(command: CommandSpec): string {
  return [
    command.alias ?? command.path.join(' '),
    ...(command.arg ? [`<${command.arg.name}>`] : []),
    ...(command.flags ?? [])
      .filter(flag => flag.required)
      .map(flag => `--${flag.name} <${flag.name}>`),
  ].join(' ');
}

function commandUsage(command: CommandSpec): string {
  const options = [
    ...GLOBAL_OPTIONS,
    ...(command.flags ?? []).map(
      flag =>
        [
          `--${flag.name}${flag.boolean ? '' : ` <${flag.name === 'input' && command.batch ? 'file' : flag.name}>`}`,
          flag.description,
        ] as const
    ),
    ...(command.acceptsFull
      ? ([['--full', 'Fetch /llms-full.txt']] as const)
      : []),
  ];
  return [
    helpLines(`Usage: jovie ${invocation(command)} [options]`, ''),
    helpLines(command.internal ? `${summary(command)}.` : command.summary, ''),
    ...(command.arg
      ? [
          `Arguments:\n${helpRow(`<${command.arg.name}>`, command.arg.description)}`,
        ]
      : []),
    `Options:\n${options.map(([label, copy]) => helpRow(label, copy)).join('\n')}`,
    ...(command.batch
      ? [
          `Batch:\n  jovie ${command.alias ?? command.path.join(' ')} --batch\n  jovie ${command.alias ?? command.path.join(' ')} --input <file>\n  Write one JSON line per input, in input order.`,
        ]
      : []),
    ...(command.alias === 'link' ? [LINK_HELP] : []),
  ].join('\n\n');
}

export function usage(
  showFleet: boolean,
  env: NodeJS.ProcessEnv = process.env,
  positionals: readonly string[] = []
): string {
  const showOperator = Boolean(env.FLEET_AUDIT_READ_TOKEN);
  const showMesh = showFleet || Boolean(env.JOVIE_MESH_TOKEN);
  const visible = (command: CommandSpec) =>
    command.internal
      ? showFleet
      : !command.operator || showFleet || showOperator;
  const command = findCommand(linkAlias(positionals));
  if (command && visible(command)) return commandUsage(command);
  const shortcut = SHORTCUTS.find(([name]) => name === positionals[0]);
  if (shortcut && shortcut[0] !== 'help') {
    const init = shortcut[0] === 'init';
    return [
      `Usage: jovie ${shortcut[0]}${init ? ' [--dir <path>]' : ''}`,
      `${shortcut[1]}.`,
      ...(init
        ? [
            'Options:\n  --dir <path>              Install in a skills directory',
          ]
        : []),
    ].join('\n\n');
  }
  if (showMesh && positionals[0] === 'mesh')
    return `Usage: jovie mesh <command> [options]\n\n${MESH_USAGE}`;
  const rows = (internal: boolean) =>
    COMMANDS.filter(
      entry => Boolean(entry.internal) === internal && visible(entry)
    )
      .map(entry =>
        helpRow(
          [
            entry.alias ?? entry.path.join(' '),
            entry.arg && `<${entry.arg.name}>`,
          ]
            .filter(Boolean)
            .join(' '),
          summary(entry)
        )
      )
      .join('\n');
  return `Usage: jovie <command> [options]

Create smart links and look up public artist data.
No login or API key needed for public commands.

Commands:
${rows(false)}
${SHORTCUTS.map(([label, copy]) => helpRow(label, copy)).join('\n')}
${showFleet ? `\nInternal fleet (requires JOVIE_WORKER_TOKEN):\n${rows(true)}\n` : ''}${showMesh ? `\n${MESH_USAGE}\n` : ''}
Options:
${GLOBAL_OPTIONS.map(([label, copy]) => helpRow(label, copy)).join('\n')}
${helpRow('--fleet', 'Include operator and mesh commands in help')}

Run \`jovie <command> --help\` for command options.
Use \`--batch\` with link or music resolve to read inputs from stdin.

Environment:
${helpRow('JOVIE_TIMEOUT_MS', 'Set the request deadline in ms (default: 30000)')}
${showFleet || showOperator ? `${helpRow('FLEET_AUDIT_READ_TOKEN', 'Authenticate fleet audit requests')}\n` : ''}
Examples:
  jovie link https://open.spotify.com/track/<id>
  jovie artist get <username> --json
`;
}
