import { z } from 'zod';
import {
  AGENT_DRAFT_TOOLS,
  agentJson,
  agentOriginAllowed,
  executeAgentDraftTool,
  guardAgentRequest,
  readAgentJson,
  reportAgentFailure,
} from '@/lib/agent-acquisition/api';
import {
  modernMetadataSchema,
  publicCatalogCache,
  readConnectorSkill,
  SKILLS_EXTENSION,
  SKILLS_PROTOCOL_VERSION,
} from '@/lib/agent-acquisition/connector-skill';
import {
  MCP_SUPPORTED_PROTOCOL_VERSIONS,
  negotiateMcpProtocolVersion,
} from '@/lib/mcp/protocol';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const messageSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string().max(200), z.number().finite()]).optional(),
  method: z.string().max(100),
  params: z.record(z.string(), z.unknown()).optional(),
});
const callSchema = z.object({
  name: z.string(),
  arguments: z.unknown().optional(),
});
const serverInfo = { name: 'jovie-artist-drafts', version: '1.0.0' };
const instructions =
  'Resolve an exact public creator profile, create an unpublished workspace, then prepare a release launch draft. Preserve acquisition fields. Keep draft_token private. Show the returned claim_url to the user: on Jovie they sign in, the artist is matched to its Spotify identity (well-known artists go through verification), and nothing is public until they publish. These tools grant no ownership or publishing.';
const supportedVersions = [
  SKILLS_PROTOCOL_VERSION,
  ...MCP_SUPPORTED_PROTOCOL_VERSIONS,
];

const rpcError = (
  code: number,
  message: string,
  id: string | number | null = null,
  status = 400,
  data?: Record<string, unknown>
) => agentJson({ jsonrpc: '2.0', id, error: { code, message, data } }, status);

function readNameHeader(request: Request) {
  const header = request.headers.get('mcp-name');
  const encoded = header?.match(/^=\?base64\?([A-Za-z0-9+/]+={0,2})\?=$/);
  if (!encoded) return header;
  const bytes = Buffer.from(encoded[1], 'base64');
  return bytes.toString('base64') === encoded[1]
    ? bytes.toString('utf8')
    : null;
}

/** Stateless JSON Streamable HTTP; drafts carry their own scoped capability. */
export async function POST(request: Request) {
  let requestId: string | number | null = null;
  try {
    const blocked = await guardAgentRequest(request);
    if (blocked) return blocked;
    const version = request.headers.get('mcp-protocol-version');
    const body = await readAgentJson(request);
    if (!body.ok)
      return rpcError(
        -32700,
        'Invalid JSON request',
        null,
        body.response.status
      );
    const parsed = messageSchema.safeParse(body.data);
    if (!parsed.success) return rpcError(-32600, 'Invalid JSON-RPC request');
    const { id, method, params } = parsed.data;
    requestId = id ?? null;
    const modern =
      version === SKILLS_PROTOCOL_VERSION ||
      request.headers.has('mcp-method') ||
      method === 'server/discover' ||
      (typeof params?._meta === 'object' &&
        params._meta !== null &&
        'io.modelcontextprotocol/protocolVersion' in params._meta);
    let skills = false;
    if (modern) {
      const metadata = modernMetadataSchema.safeParse(params?._meta);
      if (!metadata.success)
        return rpcError(-32602, 'Invalid MCP request metadata', requestId);
      const requested =
        metadata.data['io.modelcontextprotocol/protocolVersion'];
      const name = method === 'tools/call' ? params?.name : params?.uri;
      if (
        version !== requested ||
        request.headers.get('mcp-method') !== method ||
        ((method === 'tools/call' || method === 'resources/read') &&
          (typeof name !== 'string' || readNameHeader(request) !== name))
      )
        return rpcError(-32020, 'MCP request header mismatch', requestId);
      if (requested !== SKILLS_PROTOCOL_VERSION)
        return rpcError(
          -32022,
          'Unsupported protocol version',
          requestId,
          400,
          {
            requested,
            supported: supportedVersions,
          }
        );
      skills =
        metadata.data['io.modelcontextprotocol/clientCapabilities']
          .extensions?.[SKILLS_EXTENSION] !== undefined;
    } else if (
      version &&
      !MCP_SUPPORTED_PROTOCOL_VERSIONS.some(supported => supported === version)
    ) {
      return rpcError(-32600, 'Unsupported MCP protocol version');
    }
    if (id === undefined) {
      // Notifications never execute a mutation, even if named tools/call.
      return method === 'notifications/initialized' ||
        method === 'notifications/cancelled'
        ? new Response(null, {
            status: 202,
            headers: { 'Cache-Control': 'no-store' },
          })
        : rpcError(-32600, 'Unsupported notification');
    }
    const ok = (result: Record<string, unknown>) =>
      agentJson({
        jsonrpc: '2.0',
        id,
        result: modern
          ? {
              resultType: 'complete',
              _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo },
              ...result,
            }
          : result,
      });
    if (method === 'server/discover')
      return ok({
        supportedVersions,
        capabilities: skills
          ? { tools: {}, resources: {}, extensions: { [SKILLS_EXTENSION]: {} } }
          : { tools: {} },
        instructions,
        // Capabilities depend on the request's client capabilities.
        ttlMs: 0,
        cacheScope: 'private',
      });
    if (!modern && method === 'initialize')
      return ok({
        protocolVersion: negotiateMcpProtocolVersion(params?.protocolVersion),
        capabilities: { tools: {} },
        serverInfo,
        instructions,
      });
    if (method === 'ping') return ok({});
    if (method === 'tools/list')
      return ok({
        tools: AGENT_DRAFT_TOOLS,
        ...(modern ? publicCatalogCache : {}),
      });
    if (skills) {
      const result = readConnectorSkill(method, params);
      if (result === null)
        return rpcError(-32602, 'Unknown resource or cursor', id);
      if (result) return ok(result);
    }
    if (method !== 'tools/call')
      return rpcError(-32601, 'Method not found', id, modern ? 404 : 200);
    const call = callSchema.safeParse(params);
    if (
      !call.success ||
      !AGENT_DRAFT_TOOLS.some(tool => tool.name === call.data.name)
    )
      return rpcError(-32602, 'Unknown tool or invalid arguments', id, 200);
    const writeBlocked = await guardAgentRequest(
      request,
      true,
      call.data.arguments
    );
    if (writeBlocked) return writeBlocked;
    const result = await executeAgentDraftTool(
      call.data.name,
      call.data.arguments
    );
    return ok({
      content: [{ type: 'text', text: JSON.stringify(result) }],
      structuredContent: result,
      isError: result.status === 'error',
    });
  } catch {
    await reportAgentFailure();
    return rpcError(-32603, 'Service unavailable; retry later', requestId, 503);
  }
}

export function GET(request: Request) {
  return agentOriginAllowed(request)
    ? new Response(null, {
        status: 405,
        headers: { Allow: 'POST', 'Cache-Control': 'no-store' },
      })
    : rpcError(-32600, 'Origin not allowed', null, 403);
}
