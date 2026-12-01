import 'server-only';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { creatorAgents } from '@/lib/db/schema/tasks';
import {
  hashCreatorAgentToken,
  parseBearerAgentToken,
} from '@/lib/tasks/agent-token.server';
import type { AccessPolicy } from './route-pipeline';

export type ConnectedCreatorAgent = typeof creatorAgents.$inferSelect;

/** Bearer token minted for one connected creator agent. */
export function agentBearerAccess(): AccessPolicy<ConnectedCreatorAgent> {
  return {
    name: 'agent-bearer',
    async authorize(request) {
      const token = parseBearerAgentToken(request.headers.get('authorization'));
      if (!token) {
        return {
          ok: false,
          status: 401,
          body: { error: 'Missing or invalid agent bearer token' },
        };
      }

      const [agent] = await db
        .select()
        .from(creatorAgents)
        .where(eq(creatorAgents.tokenHash, hashCreatorAgentToken(token)))
        .limit(1);
      if (!agent) {
        return {
          ok: false,
          status: 401,
          body: { error: 'Agent token not recognized' },
        };
      }
      if (agent.status !== 'connected') {
        return {
          ok: false,
          status: 403,
          body: { error: `Agent is ${agent.status}` },
        };
      }
      return { ok: true, auth: agent };
    },
  };
}
