import { z } from 'zod';
import {
  FREE_LINKS_PER_MONTH,
  LINK_ERROR_CODES,
  linkResultSchema,
  makeLinkInputSchema,
} from '@/lib/smart-link-mvp/contract';
import type { JsonSchema, OpenApiResponse } from './v1/openapi';

/**
 * Public Jovie link creation (JOV-16518): POST /api/links, called by
 * `jovie link` and the make_link MCP tool. Schemas derive from the server
 * contract so the published document cannot drift from the route. Spread into
 * PUBLIC_AGENT_PATHS and PUBLIC_AGENT_SCHEMAS.
 */

const ref = (name: string): JsonSchema => ({
  $ref: `#/components/schemas/${name}`,
});

function linkResponse(
  description: string,
  schema: string,
  retryable = false
): OpenApiResponse {
  return {
    description,
    headers: {
      'Cache-Control': {
        description: 'Link responses are not cached.',
        schema: { type: 'string', enum: ['no-store'] },
      },
      ...(retryable
        ? {
            'Retry-After': {
              description: 'Seconds to wait before trying again.',
              schema: { type: 'string' },
            },
          }
        : {}),
    },
    content: { 'application/json': { schema: ref(schema) } },
  };
}

export const SMART_LINK_OPENAPI_PATHS = {
  '/api/links': {
    post: {
      operationId: 'makeLink',
      summary: 'Make one free cross-platform Jovie link',
      description: `Anonymous, no account or key. Send an ISRC, a UPC, or a track or artist link from any supported music service; the response is one public Jovie link with every platform that carries the recording. The same recording always returns the same link (status existing). A name returns status needs_choice with candidates. Anonymous callers have a monthly cap of ${FREE_LINKS_PER_MONTH} new links and are rate limited per client. Links stay unclaimed until the artist opens claimUrl. Errors return status error with a stable code. Body size is limited to 4096 bytes.`,
      security: [],
      requestBody: {
        required: true,
        content: {
          'application/json': { schema: ref('MakeLinkRequest') },
        },
      },
      responses: {
        '200': linkResponse(
          'Link created or reused, or candidates to choose from',
          'LinkResult'
        ),
        '400': linkResponse('Unsupported input', 'LinkError'),
        '404': linkResponse('No recording matched the input', 'LinkError'),
        '429': linkResponse(
          'Rate limit or monthly free-link limit reached',
          'LinkError',
          true
        ),
        '502': linkResponse('A music service failed to answer', 'LinkError'),
        '503': linkResponse(
          'Link creation is temporarily paused',
          'LinkError',
          true
        ),
      },
    },
  },
} as const;

export const SMART_LINK_OPENAPI_SCHEMAS: Readonly<Record<string, JsonSchema>> =
  {
    MakeLinkRequest: z.toJSONSchema(makeLinkInputSchema, {
      io: 'input',
    }) as JsonSchema,
    LinkResult: z.toJSONSchema(linkResultSchema) as JsonSchema,
    LinkError: {
      type: 'object',
      required: ['status', 'code'],
      properties: {
        status: { type: 'string', enum: ['error', 'not_found'] },
        code: { type: 'string', enum: [...LINK_ERROR_CODES] },
        plansUrl: { type: 'string' },
      },
    },
  };
