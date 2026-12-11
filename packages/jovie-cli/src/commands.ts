import { BATCH_FLAGS } from './batch-cli.js';
import {
  createProfile,
  fetchArtist,
  fetchArtistLlms,
  fetchOpenApi,
  fetchSiteLlms,
  lookupCreator,
  type ReportKind,
  type ResourceOptions,
  reportIssue,
} from './client.js';
import { FLEET_COMMANDS } from './fleet-contract.generated.js';
import { CliOutcome, createLink, formatLinkResult } from './link.js';
import { resolveMusic } from './music.js';

export interface CommandInput {
  readonly arg?: string;
  readonly full?: boolean;
  /** CLI `--json`: structured output instead of the human table. */
  readonly json?: boolean;
  readonly flags?: Readonly<Record<string, string | undefined>>;
  /** Set by the caller (CLI or MCP); attached to reports as safe context. */
  readonly meta?: { readonly channel: 'cli' | 'mcp'; readonly version: string };
}

export interface FlagSpec {
  readonly name: string;
  readonly description: string;
  readonly required?: boolean;
  /** Value-less switch, parsed as a boolean. */
  readonly boolean?: boolean;
  /** CLI-only flag: never advertised to MCP tools. */
  readonly cliOnly?: boolean;
}

/** One definition drives CLI dispatch, `--help`, and MCP tools. */
export interface CommandSpec {
  readonly path: readonly [string, string];
  readonly tool: string;
  readonly summary: string;
  readonly help?: string;
  /** Shorter form `--help` shows in place of the path (e.g. `link`). */
  readonly alias?: string;
  readonly arg?: { readonly name: string; readonly description: string };
  readonly acceptsFull?: boolean;
  readonly flags?: readonly FlagSpec[];
  readonly readOnly: boolean;
  /** Accepts `--batch` / `--input <file>` (newline-delimited JSONL mode). */
  readonly batch?: boolean;
  readonly internal?: boolean;
  /** Talks to an operator service (e.g. the fleet audit Worker), not the published jov.ie contract. */
  readonly operator?: boolean;
  readonly run: (
    input: CommandInput,
    options: ResourceOptions
  ) => Promise<unknown>;
}

function required(input: CommandInput): string {
  return input.arg ?? '';
}

/** Draft/operator/child commands load their handlers only when invoked. */
const goldenPath = () => import('./golden-path.js');
const audit = () => import('./audit.js');
const fleetClient = () => import('./fleet-client.js');
const views = () => import('./views-client.js');

const REPORT_FLAGS: readonly FlagSpec[] = [
  {
    name: 'title',
    description: 'Summarize the issue in one line',
    required: true,
  },
  {
    name: 'details',
    description: 'Describe what you tried, saw, and expected',
    required: true,
  },
  { name: 'command', description: 'Name the command or tool that failed' },
  { name: 'code', description: 'Include the error code you received' },
  { name: 'scenario', description: 'Describe what you were trying to do' },
];

const DRAFT_FLAGS: readonly FlagSpec[] = [
  {
    name: 'draft-id',
    description: 'Use the draft ID from workspace.create_draft',
    required: true,
  },
  {
    name: 'draft-token',
    description:
      'Use the private token from artist.search_or_import without sharing it',
    required: true,
  },
];

function report(kind: ReportKind) {
  return (input: CommandInput, options: ResourceOptions) =>
    reportIssue(
      {
        kind,
        title: input.flags?.title ?? '',
        details: input.flags?.details ?? '',
      },
      {
        command: input.flags?.command,
        apiCode: input.flags?.code,
        scenario: input.flags?.scenario,
        channel: input.meta?.channel,
        cliVersion: input.meta?.version,
        platform: `${process.platform}-${process.arch}`,
        runtime: `node ${process.versions.node}`,
      },
      options
    );
}

export const COMMANDS: readonly CommandSpec[] = [
  {
    path: ['link', 'create'],
    help: 'Create a smart link from a music URL, ISRC, or UPC',
    alias: 'link',
    tool: 'make_link',
    summary:
      'Make one public Jovie smart link from an ISRC, a UPC, or a Spotify, Apple Music, or Deezer track, album, or artist URL. Returns shortUrl and a claimUrl for the artist. Several matches return candidates: ask which one, then call again with its URL. No account or API key. Alias: link create <query>.',
    arg: {
      name: 'query',
      description:
        'ISRC, UPC, or Spotify, Apple Music, or Deezer URL (1-300 characters), e.g. https://open.spotify.com/track/<id>',
    },
    flags: [
      {
        name: 'kind',
        description: 'Choose track or artist to narrow a name search',
      },
      ...BATCH_FLAGS,
    ],
    batch: true,
    readOnly: false,
    run: async (input, options) => {
      const result = await createLink(
        required(input),
        { kind: input.flags?.kind },
        options
      );
      if (input.meta?.channel !== 'cli') return result;
      if (input.json)
        return new CliOutcome(
          JSON.stringify(result),
          formatLinkResult(result).exitCode
        );
      const text = formatLinkResult(result);
      return new CliOutcome(text.stdout, text.exitCode, text.stderr);
    },
  },
  {
    path: ['music', 'resolve'],
    tool: 'resolve_music',
    summary:
      'Resolve music links and artist identities through official catalogs and MusicBrainz. Ambiguous names return choices.',
    arg: {
      name: 'input',
      description:
        'Artist name/URL/MBID, Spotify, Apple Music, or Deezer track/album URL, ISRC, or UPC. Use --kind and --artist for track/album title searches.',
    },
    flags: [
      { name: 'kind', description: 'Choose artist (default), track, or album' },
      {
        name: 'artist',
        description: 'Name the artist when searching by track or album title',
      },
      {
        name: 'territory',
        description: 'Set the catalog country with a two-letter country code',
      },
      ...BATCH_FLAGS,
    ],
    batch: true,
    readOnly: true,
    run: (input, options) =>
      resolveMusic(
        required(input),
        {
          kind: input.flags?.kind,
          artist: input.flags?.artist,
          territory: input.flags?.territory,
        },
        options
      ),
  },
  {
    path: ['audit', 'who'],
    tool: 'audit_who',
    operator: true,
    summary:
      'Find fleet activity for a repo, PR, issue, or branch. Requires FLEET_AUDIT_READ_TOKEN.',
    arg: {
      name: 'target',
      description: 'Substring of the target, e.g. a repo, PR URL, or branch',
    },
    flags: [
      {
        name: 'since',
        description: 'Window start: 7d, 24h, 30m, or an ISO timestamp',
      },
      { name: 'limit', description: 'Max events, 1-200 (default 50)' },
    ],
    readOnly: true,
    run: async (input, options) => {
      const { auditWho, formatWho } = await audit();
      const result = await auditWho(
        {
          target: required(input),
          since: input.flags?.since,
          limit: input.flags?.limit,
        },
        options
      );
      return input.meta?.channel === 'cli' && !input.json
        ? formatWho(result)
        : result;
    },
  },
  {
    path: ['audit', 'summary'],
    tool: 'audit_summary',
    operator: true,
    summary:
      'Show fleet activity and storage usage for the last 7 days. Requires FLEET_AUDIT_READ_TOKEN.',
    readOnly: true,
    run: async (input, options) => {
      const { auditSummary, formatSummary } = await audit();
      const result = await auditSummary(options);
      return input.meta?.channel === 'cli' && !input.json
        ? formatSummary(result)
        : result;
    },
  },
  ...FLEET_COMMANDS.map(command => ({
    internal: true,
    path: command.path,
    tool: command.tool,
    summary: command.summary,
    help: `Run ${command.path.join(' ')} as a worker`,
    readOnly: command.readOnly,
    flags: [
      {
        name: 'profile',
        description: 'Identify the worker by profile UUID',
        required: true,
      },
      {
        name: 'idempotency-key',
        description: 'Use the same key when retrying this request',
        required: true,
      },
      {
        name: 'input',
        description: 'Canonical domain input as JSON',
        required: true,
      },
    ],
    run: async (input: CommandInput, options: ResourceOptions) => {
      const { invokeFleetAction } = await fleetClient();
      return invokeFleetAction(
        command.id,
        {
          profile: input.flags?.profile ?? '',
          key: input.flags?.['idempotency-key'] ?? '',
          value: input.flags?.input ?? '',
          channel: input.meta?.channel ?? 'cli',
          version: input.meta?.version ?? '0.0.0',
        },
        options
      );
    },
  })),
  {
    path: ['profile', 'create'],
    tool: 'create_profile',
    summary:
      'Create (or find) a Jovie profile for a Spotify artist. Returns profileUrl and, when unclaimed, a claimUrl the artist opens to take ownership.',
    arg: {
      name: 'url',
      description:
        'Spotify artist URL, e.g. https://open.spotify.com/artist/<id>',
    },
    readOnly: false,
    run: (input, options) => createProfile(required(input), options),
  },
  {
    path: ['creator', 'lookup'],
    tool: 'lookup_creator',
    summary:
      'Resolve an existing Jovie profile from a YouTube, Instagram, TikTok, or Linktree URL or platform:handle. Only YouTube channels support extraction; unmatched Instagram, TikTok, and Linktree inputs return SOURCE_UNSUPPORTED. Bandcamp and custom websites return UNSUPPORTED_URL. Never creates a profile.',
    help: 'Look up a creator by URL or handle',
    arg: {
      name: 'url-or-handle',
      description:
        'YouTube channel URL or youtube:handle; Instagram, TikTok, or Linktree profile URL or platform:handle for existing Jovie profiles only. Other sites are unsupported.',
    },
    readOnly: true,
    run: (input, options) => lookupCreator(required(input), options),
  },
  {
    path: ['artist', 'get'],
    tool: 'get_artist',
    summary:
      'Fetch a public artist profile: bio, links, releases, events, merch.',
    arg: { name: 'username', description: 'Jovie username, e.g. radiohead' },
    readOnly: true,
    run: (input, options) => fetchArtist(required(input), options),
  },
  {
    path: ['artist', 'llms'],
    tool: 'get_artist_guide',
    summary: "Fetch an artist's machine-readable guide (llms.txt).",
    arg: { name: 'username', description: 'Jovie username' },
    readOnly: true,
    run: (input, options) => fetchArtistLlms(required(input), options),
  },
  {
    path: ['api', 'openapi'],
    tool: 'get_openapi',
    summary: 'Fetch the public Jovie OpenAPI contract.',
    readOnly: true,
    run: (_input, options) => fetchOpenApi(options),
  },
  {
    path: ['docs', 'llms'],
    tool: 'get_docs',
    summary:
      'Fetch the Jovie agent guide (llms.txt, or llms-full.txt with full).',
    acceptsFull: true,
    readOnly: true,
    run: (input, options) => fetchSiteLlms(input.full === true, options),
  },
  {
    path: ['report', 'bug'],
    tool: 'report_issue',
    summary:
      'Report a Jovie bug you hit (something failed or returned wrong data). Returns a reportId.',
    flags: REPORT_FLAGS,
    readOnly: false,
    run: report('bug'),
  },
  {
    path: ['claim', 'handle'],
    tool: 'claim_handle',
    summary:
      'Check and reserve jov.ie/<handle> for the draft artist. Taken handles return numbered suggested_alternatives; high-reach artists are routed to the verification path. Reservation completes when the artist signs in through claim_url.',
    arg: {
      name: 'handle',
      description: 'The handle to reserve, e.g. radiohead',
    },
    flags: DRAFT_FLAGS,
    readOnly: false,
    run: async (input, options) => {
      const { claimHandle, draftRef } = await goldenPath();
      return claimHandle(required(input), draftRef(input.flags ?? {}), options);
    },
  },
  {
    path: ['onboarding', 'answer'],
    tool: 'answer_onboarding_question',
    summary:
      'Record one onboarding Mom Test answer on the draft. Ask the questions conversationally (never lead, never ask willingness-to-pay), then pass --question lastGrowthAttempt|promoSpend and --answer.',
    flags: [
      ...DRAFT_FLAGS,
      {
        name: 'question',
        description: 'lastGrowthAttempt or promoSpend',
        required: true,
      },
      { name: 'answer', description: "The artist's answer", required: true },
    ],
    readOnly: false,
    run: async (input, options) => {
      const { answerOnboardingQuestion, draftRef } = await goldenPath();
      return answerOnboardingQuestion(
        input.flags?.question ?? '',
        input.flags?.answer ?? '',
        draftRef(input.flags ?? {}),
        options
      );
    },
  },
  {
    path: ['onboarding', 'qualify'],
    tool: 'get_qualification',
    summary:
      'Run the shared qualification for the draft artist. Returns qualified or queued with a reason; queued carries the locked waitlist line.',
    flags: DRAFT_FLAGS,
    readOnly: true,
    run: async (input, options) => {
      const { draftRef, getQualification } = await goldenPath();
      return getQualification(draftRef(input.flags ?? {}), options);
    },
  },
  {
    path: ['onboarding', 'setup'],
    tool: 'build_profile',
    summary:
      "Build the draft profile from the artist's public data, including the real catalog preview when available. Nothing is published.",
    flags: DRAFT_FLAGS,
    readOnly: false,
    run: async (input, options) => {
      const { buildProfile, draftRef } = await import('./golden-path.js');
      return buildProfile(draftRef(input.flags ?? {}), options);
    },
  },
  {
    path: ['onboarding', 'publish'],
    tool: 'publish_profile',
    summary:
      'Get the claim URL. The artist signs in and publishes from the dashboard.',
    flags: DRAFT_FLAGS,
    readOnly: false,
    run: async (input, options) => {
      const { draftRef, publishProfile } = await goldenPath();
      return publishProfile(draftRef(input.flags ?? {}), options);
    },
  },
  {
    path: ['profile', 'share'],
    tool: 'share_profile',
    summary:
      'Return the public jov.ie profile URL plus a factual share line for an already-public profile.',
    arg: { name: 'username', description: 'Jovie username to share' },
    readOnly: true,
    run: async (input, options) => {
      const { shareProfile } = await goldenPath();
      return shareProfile(required(input), options);
    },
  },
  {
    path: ['profile', 'upgrade'],
    tool: 'start_upgrade',
    summary:
      'Return the existing Jovie checkout entry for the draft artist. Plans and prices are shown on Jovie from offer truth; never state a price yourself.',
    flags: DRAFT_FLAGS,
    readOnly: true,
    run: async (input, options) => {
      const { draftRef, startUpgrade } = await goldenPath();
      return startUpgrade(draftRef(input.flags ?? {}), options);
    },
  },
  {
    path: ['view', 'publish'],
    tool: 'publish_view',
    summary:
      'Publish a jovie.view.v1 JSON spec (stat, sparkline, table, text and sandboxed html blocks) and print the share link that opens it in the dashboard. Needs JOVIE_OVIE_TOKEN in the environment. Pass --id to publish a new version of an existing view.',
    flags: [
      {
        name: 'file',
        description: 'Read the JSON spec from a file (CLI only)',
      },
      { name: 'spec', description: 'Pass the JSON spec inline' },
      { name: 'id', description: 'Publish a new version of this view ID' },
    ],
    readOnly: false,
    operator: true,
    run: async (input, options) => {
      const { publishView } = await views();
      const published = await publishView(
        {
          file: input.flags?.file,
          spec: input.flags?.spec,
          id: input.flags?.id,
          channel: input.meta?.channel ?? 'cli',
        },
        options
      );
      return input.json ? published : published.url;
    },
  },
  {
    path: ['report', 'feedback'],
    tool: 'report_feedback',
    summary:
      'Send feedback on Jovie (confusing, missing, or slow). Returns a reportId.',
    flags: REPORT_FLAGS,
    readOnly: false,
    run: report('feedback'),
  },
];

export function findCommand(
  positionals: readonly string[]
): CommandSpec | undefined {
  return COMMANDS.find(
    command =>
      command.path[0] === positionals[0] && command.path[1] === positionals[1]
  );
}
