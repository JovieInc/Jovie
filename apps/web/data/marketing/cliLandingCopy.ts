/** /cli marketing copy (copy-in-data; not raw JSX literals). */

export const CLI_WORKFLOWS_HEADING = 'What you can do';

export const CLI_WORKFLOWS_INTRO =
  'Common jobs for agents and automations. Exact commands and flags are in the reference below.';

export const CLI_INSTALL_LEAD =
  'Start read-only with npx (unpinned). The third line below runs smart-link create and can create or reuse a link. Global install is optional. The npm registry carries @jovie/cli releases such as 26.12.4. Check jovie --version after install. That is separate from MCP client config and from the 0.0.0 manifest version in the repo server.json registry file.';

export const CLI_INSTALL_QUICKSTART = `npx -y @jovie/cli --help
npx -y @jovie/cli music resolve USRC17607839 --json
npx -y @jovie/cli link USRC17607839
npm install --global @jovie/cli
jovie --version`;

export const CLI_INSTALL_TAGS = [
  'No account',
  'No API key',
  'Remote MCP',
  'stdio MCP',
  'JSON output',
] as const;

export const CLI_REFERENCE_HEADING = 'CLI reference';

export const CLI_REFERENCE_INTRO =
  'Anonymous public commands accept --base-url and --json. --json emits JSON for API responses and wraps text resources as {"content":"..."}. Profile create and other credentialed commands follow the CLI client HTTPS and origin rules separately.';

export const CLI_MCP_CLIENTS_HEADING = 'MCP Clients';

export const CLI_MCP_REMOTE_URL = 'https://jov.ie/api/music/mcp';

export const CLI_MCP_REMOTE_BODY = [
  `In Claude, open Settings, then Connectors. Choose Add custom connector, name it Jovie and paste ${CLI_MCP_REMOTE_URL}. Select Add. No sign-in is required.`,
  'The remote server uses Streamable HTTP and offers three read-only tools. Search returns ranked artist candidates and IDs. Fetch returns an artist’s name, genres, source link and biography when available. Resolve returns provider links for an artist, track or album, or possible matches when the result is uncertain.',
  'Try “Find Daft Punk on Spotify and show me their genres.” Or ask “Where can I listen to Get Lucky by Daft Punk?”',
] as const;

export const CLI_MCP_STDIO_BODY =
  'Local stdio: run npx -y @jovie/cli mcp and point your MCP client at that process. Verify with initialize and tools/list (one JSON object per line):';

export const CLI_MCP_STDIO_VERIFY = `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"verify","version":"1.0.0"}}}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}`;

export const CLI_JAVASCRIPT_CLIENT = {
  title: 'JavaScript client',
  install: 'npm install @jovie/cli',
  description:
    'Install the npm package for programmatic access. That is separate from wiring an MCP client or running the init command for skills.',
  example: `import { fetchArtist } from '@jovie/cli';

const profile = await fetchArtist('tim');`,
} as const;

export const CLI_MAINTAINER_NOTE =
  'Maintainer note: package publication is main-only and provenance-required. A local checkout can run the same command surface with pnpm --filter @jovie/cli dev.';

export const CLI_DOCUMENTED_COMMANDS = [
  {
    command: 'jovie link',
    request:
      'POST /api/links with a catalog code or provider link. On created or existing links the CLI may print shortUrl and claimUrl when the server returns them. Already-claimed links omit claimUrl. Ambiguous input exits 3 (pick a candidate and re-run). Catalog limits and rate limits map to exit 10 through 16.',
  },
  {
    command: 'jovie music resolve',
    request:
      'POST /api/music/mcp (resolve_music; read-only, no account). Ambiguous names return choices without writing data.',
  },
  {
    command: 'jovie profile create',
    request:
      'POST /api/agents/profiles (HTTPS profile URL rules apply; separate from anonymous public reads)',
  },
  {
    command: 'jovie artist get',
    request: 'GET /api/v1/{username}',
  },
  {
    command: 'jovie artist llms',
    request: 'GET /{username}/llms.txt',
  },
  {
    command: 'jovie api openapi',
    request: 'GET /api/v1/openapi.json',
  },
  {
    command: 'jovie docs llms',
    request: 'GET /llms.txt',
  },
  {
    command: 'jovie docs llms --full',
    request: 'GET /llms-full.txt',
  },
  {
    command: 'jovie mcp',
    request:
      'Starts the CLI local stdio MCP adapter (JSON-RPC on stdin/stdout). Exposes registered CLI commands as tools when listed. Not every shell invocation is MCP.',
  },
  {
    command: 'jovie init',
    request:
      'Installs the Jovie SKILL.md into detected agent hosts on this machine (Claude, Codex, OpenClaw, Hermes when present). Skills are not the MCP server connection.',
  },
  {
    command: 'jovie skill',
    request: 'Prints the Jovie SKILL.md for agents',
  },
] as const;

export const CLI_FAQ_ITEMS = [
  {
    question: 'Does the CLI require an account or API key?',
    answer:
      'No. Anonymous public reads and smart-link creation need no login. Profile create and report commands are the documented writes; profile create follows the CLI HTTPS profile URL rules. The CLI does not cache responses or send telemetry.',
  },
  {
    question: 'Which Node.js version does it need?',
    answer:
      'Node.js 24.24.0 or later, including Node 26. That matches the published package engines field.',
  },
  {
    question: 'Can I point it at another Jovie deployment?',
    answer:
      'For anonymous public commands, pass --base-url with an http or https origin and no path, credentials, or query parameters. Agent profile and other credentialed flows follow the CLI client production origin rules separately.',
  },
  {
    question: 'What happens when a command fails?',
    answer:
      'Most commands exit 0 on success, 1 on request or response failure, and 2 on invalid usage. jovie link also exits 3 when several matches need a choice (re-run with a candidate URL). Typed link errors use 10 RATE_LIMITED, 11 UNSUPPORTED_INPUT, 12 NOT_FOUND, 13 FEATURE_DISABLED, 14 BUDGET_EXHAUSTED, 15 LIMIT_REACHED, and 16 UPSTREAM_FAILURE.',
  },
] as const;

export const CLI_JOBS = [
  {
    title: 'Make a smart link',
    body: 'Prefer a read-only check first (--help or music resolve). One-shot npx -y @jovie/cli link runs unpinned and creates or reuses a link; optional npm install --global @jovie/cli puts the CLI on your path. shortUrl and claimUrl appear when the server returns them. claimUrl is for taking ownership after you verify the profile; already-claimed links may omit it.',
  },
  {
    title: 'Give a creator a profile',
    body: 'Create a Jovie profile from a Spotify profile link. You get the profile URL and a claim link the creator opens to take ownership.',
  },
  {
    title: 'Plug Jovie into an agent',
    body: 'Use remote MCP at the public music endpoint, run jovie mcp for local stdio tools, or run jovie init to install the skill into detected hosts. A working setup means the MCP client reaches the configured endpoint and completes initialize plus tools/list, not only copying an install snippet.',
  },
  {
    title: 'Get a profile',
    body: 'Fetch the structured public profile for a real Jovie username. Add --json when you want to pipe the response into another tool.',
  },
  {
    title: 'Give a profile to an agent',
    body: 'Fetch the profile public llms.txt context so an agent can understand the creator without scraping a profile page.',
  },
  {
    title: 'Build against Jovie',
    body: 'Read the canonical public OpenAPI contract directly from the terminal.',
  },
  {
    title: 'Give Jovie to an agent',
    body: 'Fetch Jovie machine-readable documentation. Use --full when the complete documentation context is useful.',
  },
] as const;
