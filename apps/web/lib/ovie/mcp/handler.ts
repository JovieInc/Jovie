import { authorizeOvieMcpAccess, listOvieMcpTools } from './authorize';
import { OVIE_OAUTH_PROTECTED_RESOURCE_METADATA_PATH } from './oauth-contract';
import { parseJsonRpc, rpcError, rpcOk } from './protocol';
import type { OperatingStore } from './store';
import { getDefaultOperatingStore } from './store';
import { callOvieMcpTool } from './tools';
import {
  type JsonRpcRequest,
  OVIE_MCP_IDENTITY,
  OVIE_MCP_PROTOCOL_VERSION,
  OVIE_MCP_SERVER_NAME,
  OvieMcpInputError,
  type OvieMcpPrincipal,
} from './types';

export const UNAUTHENTICATED_WWW_AUTHENTICATE = `Bearer realm="ovie", resource_metadata="${OVIE_OAUTH_PROTECTED_RESOURCE_METADATA_PATH}"`;

export type OvieMcpHandleResult = {
  readonly status: number;
  readonly body: unknown;
  readonly headers?: Record<string, string>;
};

export async function handleOvieMcpRequest(input: {
  readonly body: unknown;
  readonly principal: OvieMcpPrincipal;
  readonly store?: OperatingStore;
}): Promise<OvieMcpHandleResult> {
  const parsed = parseJsonRpc(input.body);
  if (!parsed?.method) {
    return { status: 200, body: rpcError(null, -32700, 'Parse error') };
  }

  const access = authorizeOvieMcpAccess(input.principal);
  if (!access.ok) {
    return {
      status: access.status,
      body: rpcError(parsed.id, -32001, access.message),
      ...(access.status === 401
        ? { headers: { 'www-authenticate': UNAUTHENTICATED_WWW_AUTHENTICATE } }
        : {}),
    };
  }

  try {
    const store = input.store ?? getDefaultOperatingStore();
    return await dispatchAuthenticated(parsed, input.principal, store);
  } catch (error) {
    if (error instanceof OvieMcpInputError) {
      return {
        status: 200,
        body: rpcError(parsed.id, -32602, error.publicMessage),
      };
    }
    return { status: 200, body: rpcError(parsed.id, -32603, 'internal error') };
  }
}

async function dispatchAuthenticated(
  request: JsonRpcRequest,
  principal: OvieMcpPrincipal,
  store: OperatingStore
): Promise<OvieMcpHandleResult> {
  const id = request.id;
  switch (request.method) {
    case 'initialize':
      return {
        status: 200,
        body: rpcOk(id, {
          protocolVersion: OVIE_MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: {
            name: OVIE_MCP_SERVER_NAME,
            version: '1.0.0',
            identity: OVIE_MCP_IDENTITY,
          },
        }),
      };
    case 'notifications/initialized':
      return { status: 202, body: null };
    case 'tools/list':
      return {
        status: 200,
        body: rpcOk(id, { tools: listOvieMcpTools() }),
      };
    case 'tools/call': {
      const params = (request.params ?? {}) as Record<string, unknown>;
      const name = typeof params.name === 'string' ? params.name : '';
      const args =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};
      const called = await callOvieMcpTool(store, principal, name, args);
      if (!called.ok) {
        if (called.status === 401 || called.status === 403) {
          return {
            status: called.status,
            body: rpcError(
              id,
              -32001,
              called.message,
              called.code ? { code: called.code } : undefined
            ),
          };
        }
        return { status: 200, body: rpcError(id, -32602, called.message) };
      }
      return {
        status: 200,
        body: rpcOk(id, {
          content: [{ type: 'text', text: JSON.stringify(called.result) }],
          structuredContent: called.result,
        }),
      };
    }
    default:
      return {
        status: 200,
        body: rpcError(id, -32601, 'Method not found'),
      };
  }
}
