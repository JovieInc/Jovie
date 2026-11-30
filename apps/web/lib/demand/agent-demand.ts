import { createHmac, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { isSyntheticTraffic } from '@/lib/acquisition/synthetic-traffic';
import { parseAgentArtistInput } from '@/lib/agent-acquisition/artist-input';
import { clusterKeyFor, normalizeDemandSignal } from './demand-map';
import type { DemandEntity, DemandSignal } from './types';

export const DEMAND_RECEIPT_PREFIX = 'agent-demand:v1:';

const capabilities: Readonly<Record<string, readonly [string, string]>> = {
  search: ['artist-search', 'identify-artist'],
  'artist.search_or_import': ['artist-search', 'identify-artist'],
  fetch: ['artist-identity', 'verify-artist-identity'],
  resolve: ['music-identity', 'resolve-catalog-identity'],
  'workspace.create_draft': ['artist-profile-draft', 'prepare-artist-profile'],
  'release.prepare_launch': ['release-launch-draft', 'prepare-release-launch'],
  'profile.create': ['artist-profile-create', 'create-artist-profile'],
  'creator.lookup': ['creator-lookup', 'identify-creator'],
};

export type DemandAnswer = 'full' | 'partial' | 'incorrect' | 'none';

export interface AgentDemandReceipt {
  readonly schema: 'agent-demand/v1';
  readonly receiptId: string;
  readonly clusterKey: string;
  readonly signal: DemandSignal;
  readonly answer: DemandAnswer;
  readonly result: string;
  readonly suggestedWorkaround?: string;
  readonly publicArtistId?: string;
  readonly elapsedMs: number;
  readonly runtime: 'cli' | 'mcp' | 'http';
}

function publicArtistIdentity(
  value: unknown
): { entity: DemandEntity; publicArtistId: string } | undefined {
  if (typeof value !== 'string' || value.length > 500) return;
  // Unqualified text could be a private query or credential.
  if (!/^(?:https:\/\/|spotify:|apple_music:)/i.test(value)) return;
  const parsed = parseAgentArtistInput({ input: value });
  if (parsed.kind !== 'exact') return;
  // Encode uppercase characters before the map's lowercase normalization.
  const id = parsed.id.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase());
  return {
    entity: { kind: 'artist', name: parsed.provider + ':' + id },
    publicArtistId: parsed.provider + ':' + parsed.id,
  };
}

/** A tool name is the raw receipt. Arguments and response payloads can carry
 * bearer capabilities and private queries, so only allowlisted public IDs
 * and server-selected result labels are projected into evidence. */
export function buildAgentDemandReceipt(input: {
  headers: Headers;
  surface: 'agent-api' | 'mcp';
  tool: string;
  args: unknown;
  supported: boolean;
  answer: DemandAnswer;
  result: string;
  startedAt: number;
  secret?: string;
}): AgentDemandReceipt {
  const { headers, tool, args, supported, answer, result, startedAt, secret } =
    input;
  const userAgent = headers.get('user-agent') ?? '';
  const cli = /^jovie-cli(?:\/|$)/i.test(userAgent);
  const mcp = input.surface === 'mcp' || (cli && userAgent.endsWith(' mcp'));
  const synthetic = isSyntheticTraffic(headers);
  // Only the deployment-owned forwarding header is eligible. Session IDs,
  // installation IDs and generic forwarding headers can be rotated by callers.
  const ip = headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  const fingerprint =
    secret && ip && isIP(ip)
      ? createHmac('sha256', secret)
          .update(`jovie:agent-demand:v1:${ip}`)
          .digest('hex')
      : undefined;
  const kind = synthetic
    ? 'internal-synthetic'
    : fingerprint
      ? 'external-organic'
      : 'unknown';
  const rawTool =
    /^[a-z][a-z0-9]{0,19}(?:[._ -][a-z0-9]{1,20})*$/i.test(tool) &&
    tool.length <= 64 &&
    !/^(?:sk[-_]|gh[pousr]_|github_pat_|jwf[._-]|eyj)/i.test(tool)
      ? tool
      : 'unrecognized-tool';
  const toolKey = rawTool.toLowerCase().replace(/[._ ]/g, '-');
  const [capability, job] = Object.hasOwn(capabilities, tool)
    ? capabilities[tool]!
    : [toolKey, 'request-agent-capability'];
  const fields =
    args && typeof args === 'object' ? (args as Record<string, unknown>) : {};
  const artist = publicArtistIdentity(
    fields.artist_id ?? fields.id ?? fields.input ?? fields.url
  );
  const catalogInput =
    typeof fields.input === 'string' ? fields.input.trim() : '';
  const catalogEntity =
    tool === 'resolve' &&
    fields.kind === 'track' &&
    /^(?:isrc:)?[a-z]{2}[a-z0-9]{3}\d{7}$/i.test(catalogInput)
      ? {
          kind: 'song' as const,
          name: 'isrc:' + catalogInput.replace(/^isrc:/i, ''),
        }
      : tool === 'resolve' &&
          fields.kind === 'album' &&
          /^(?:upc:)?\d{12,14}$/i.test(catalogInput)
        ? {
            kind: 'release' as const,
            name: 'upc:' + catalogInput.replace(/^upc:/i, ''),
          }
        : undefined;
  const nameLookup =
    tool === 'search' ||
    tool === 'artist.search_or_import' ||
    (tool === 'resolve' &&
      (fields.kind === undefined || fields.kind === 'artist'))
      ? parseAgentArtistInput({ input: fields.input })
      : undefined;
  const unresolvedArtist =
    secret && nameLookup?.kind === 'search'
      ? {
          kind: 'artist' as const,
          name:
            'query:' +
            createHmac('sha256', secret)
              .update(
                'jovie:agent-demand:artist-query:v1:' +
                  nameLookup.query
                    .normalize('NFKC')
                    .toLowerCase()
                    .replace(/\s+/g, ' ')
              )
              .digest('hex'),
        }
      : undefined;
  const entity = artist?.entity ?? catalogEntity ?? unresolvedArtist;
  const receiptId = randomUUID();
  const signal = normalizeDemandSignal({
    observedAt: new Date(startedAt).toISOString(),
    surface: cli ? 'cli' : input.surface,
    request: capability,
    capability,
    job,
    entity,
    provenance: {
      kind,
      sourceKey: `${kind}:${fingerprint ?? 'unattributed'}`,
      requestId: receiptId,
    },
    supported,
    icpAdjacent: !!artist && supported && answer === 'full',
  });
  return {
    schema: 'agent-demand/v1',
    receiptId,
    clusterKey: clusterKeyFor(signal),
    signal: { ...signal, rawRequest: rawTool },
    ...(artist ? { publicArtistId: artist.publicArtistId } : {}),
    ...(result === 'selection-required'
      ? { suggestedWorkaround: 'select-exact-identity' }
      : {}),
    ...(result === 'unsupported-source' && tool === 'profile.create'
      ? { suggestedWorkaround: 'use-spotify-artist-url' }
      : {}),
    ...(result === 'unsupported-source' && tool === 'creator.lookup'
      ? { suggestedWorkaround: 'lookup-exact-jovie-username' }
      : {}),
    answer,
    result,
    runtime: mcp ? 'mcp' : cli ? 'cli' : 'http',
    elapsedMs: Math.max(0, Date.now() - startedAt),
  };
}
