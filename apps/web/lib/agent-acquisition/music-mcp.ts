import 'server-only';

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { executePublicMusicRead } from '@/lib/music-resolver/public-execution';
import {
  musicResolveOutputSchema,
  musicResolveSchema,
  resolvePublicMusic,
} from '@/lib/music-resolver/public-read';
import {
  fetchMusicArtist,
  musicFetchOutputSchema,
  musicFetchSchema,
  musicSearchOutputSchema,
  musicSearchSchema,
  searchMusicArtists,
} from './music-read';

const annotations = (title: string) => ({
  title,
  annotations: {
    title,
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
});

const messages: Record<string, string> = {
  INVALID_INPUT:
    'Check the listed fields against the tool inputs and try again.',
  UNSUPPORTED_INPUT: 'Use a supported music URL, identifier or name.',
  UPSTREAM_FAILURE: 'A music provider is unavailable. Try again shortly.',
  UPSTREAM_TIMEOUT: 'The music lookup timed out. Try again shortly.',
  ARTIST_NOT_FOUND: 'Check the artist ID or search by name for a current ID.',
  UNKNOWN_TOOL: 'Choose resolve, search or fetch.',
  CANCELLED: 'The request was cancelled. Start a new lookup to continue.',
};

function resolveFields(input: z.infer<typeof musicResolveSchema>) {
  if (input.kind === 'artist' && (input.artist || input.territory))
    return ['artist', 'territory'].filter(key => Object.hasOwn(input, key));
  if (input.kind === 'album' && !input.artist && !input.input.includes(':'))
    return ['artist'];
  return ['input'];
}

function invalidInput(error: z.ZodError) {
  // Only schema paths are safe. Zod messages can contain caller-supplied keys.
  return toolResult(
    { error: { code: 'INVALID_INPUT', retryable: false } },
    error.issues.map(issue => String(issue.path[0] ?? '$'))
  );
}

function toolResult(
  value: Record<string, unknown>,
  paths: string[] = []
): CallToolResult {
  let result = value;
  if (value.error) {
    const { code, retryable } = value.error as {
      code: string;
      retryable: boolean;
    };
    result = {
      error: {
        code,
        retryable,
        message: messages[code] ?? 'Check the request and try again.',
        ...(code === 'INVALID_INPUT' && {
          fields: [...new Set(paths)].map(path => ({
            path,
            message:
              path === '$'
                ? 'Use only the listed tool inputs.'
                : 'Check the value and format of this field.',
          })),
        }),
      },
    };
  }
  return {
    content: [{ type: 'text', text: JSON.stringify(result) }],
    structuredContent: result,
    isError: 'error' in result,
  };
}

export { MUSIC_READ_TIMEOUT_MS } from '@/lib/music-resolver/public-execution';

async function readResult(
  operation: (signal: AbortSignal) => Promise<Record<string, unknown>>,
  requestSignal: AbortSignal | undefined,
  paths: string[],
  sdkSignal: AbortSignal
): Promise<CallToolResult> {
  return toolResult(
    await executePublicMusicRead(operation, requestSignal, sdkSignal),
    paths
  );
}

/** Transport adapter only. The existing resolver owns provider business logic. */
export function createMusicMcpServer(requestSignal?: AbortSignal) {
  const server = new Server(
    { name: 'jovie-music-identity', version: '0.1.0' },
    {
      capabilities: { tools: {} },
      instructions:
        'Public, read-only music lookup. Name searches return ranked candidates. Provider links describe catalog identities and do not establish account ownership.',
    }
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'resolve',
        ...annotations('Resolve music across providers'),
        description:
          'Resolve returns provider links, source evidence and possible matches for an artist, track or album. It accepts catalog URLs, IDs and text searches.',
        inputSchema: z.toJSONSchema(musicResolveSchema, { target: 'draft-7' }),
        outputSchema: z.toJSONSchema(musicResolveOutputSchema, {
          target: 'draft-7',
        }),
        securitySchemes: [{ type: 'noauth' }],
        _meta: { securitySchemes: [{ type: 'noauth' }] },
      },
      {
        name: 'search',
        ...annotations('Search artist identities'),
        description:
          'Search finds artists by name, Spotify or Apple Music artist URL, or provider ID. Name searches return ranked candidates, not a verified match.',
        inputSchema: z.toJSONSchema(musicSearchSchema, { target: 'draft-7' }),
        outputSchema: z.toJSONSchema(musicSearchOutputSchema, {
          target: 'draft-7',
        }),
        securitySchemes: [{ type: 'noauth' }],
        _meta: { securitySchemes: [{ type: 'noauth' }] },
      },
      {
        name: 'fetch',
        ...annotations('Fetch artist identity'),
        description:
          'Fetch returns the artist name, biography, genres and source link for an exact ID from search. The biography can be empty.',
        inputSchema: z.toJSONSchema(musicFetchSchema, { target: 'draft-7' }),
        outputSchema: z.toJSONSchema(musicFetchOutputSchema, {
          target: 'draft-7',
        }),
        securitySchemes: [{ type: 'noauth' }],
        _meta: { securitySchemes: [{ type: 'noauth' }] },
      },
    ],
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
    if (params.name === 'resolve') {
      const input = musicResolveSchema.safeParse(params.arguments);
      if (!input.success) return invalidInput(input.error);
      return readResult(
        signal => resolvePublicMusic(input.data, signal),
        requestSignal,
        resolveFields(input.data),
        extra.signal
      );
    }

    // Domain errors have stable machine-readable codes. The SDK owns protocol
    // framing; the exact schemas advertised above own argument validation.
    if (params.name === 'search') {
      const input = musicSearchSchema.safeParse(params.arguments);
      if (!input.success) return invalidInput(input.error);
      return readResult(
        async signal => {
          const result = await searchMusicArtists(input.data, signal);
          return 'error' in result
            ? result
            : musicSearchOutputSchema.parse(result);
        },
        requestSignal,
        ['query'],
        extra.signal
      );
    }
    if (params.name === 'fetch') {
      const input = musicFetchSchema.safeParse(params.arguments);
      if (!input.success) return invalidInput(input.error);
      return readResult(
        async signal => {
          const result = await fetchMusicArtist(input.data, signal);
          return 'error' in result
            ? result
            : musicFetchOutputSchema.parse(result);
        },
        requestSignal,
        ['id'],
        extra.signal
      );
    }
    return toolResult({ error: { code: 'UNKNOWN_TOOL', retryable: false } });
  });
  return server;
}
