import 'server-only';

import { createHash, randomBytes } from 'node:crypto';
import type { TaskView } from './types';

const TOKEN_PREFIX = 'jva_';

const BLOCKED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
  'metadata.google.internal',
  '169.254.169.254',
]);

function isPrivateIpv4(host: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function hashCreatorAgentToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function generateCreatorAgentToken(): {
  readonly token: string;
  readonly tokenHash: string;
  readonly tokenPrefix: string;
} {
  const token = `${TOKEN_PREFIX}${randomBytes(24).toString('base64url')}`;
  return {
    token,
    tokenHash: hashCreatorAgentToken(token),
    tokenPrefix: token.slice(0, 12),
  };
}

export function parseBearerAgentToken(
  authHeader: string | null | undefined
): string | null {
  if (!authHeader) return null;
  const trimmed = authHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bearer ')) return null;
  const token = trimmed.slice(7).trim();
  if (
    !token.startsWith(TOKEN_PREFIX) ||
    token.length < 16 ||
    token.length > 128
  ) {
    return null;
  }
  return token;
}

/** Requires HTTPS and blocks loopback / private / link-local addresses against SSRF. */
export function validateAgentWebhookUrl(
  rawUrl: string | null | undefined
): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Webhook URL must be a valid https:// URL');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Webhook URL must use https://');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Webhook URL must not include embedded credentials');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    BLOCKED_HOSTS.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    isPrivateIpv4(host)
  ) {
    throw new Error('Webhook URL cannot target a private or local network');
  }
  return parsed.toString();
}

export async function dispatchAgentTaskWake(input: {
  readonly agent: {
    readonly id: string;
    readonly name: string;
    readonly webhookUrl: string | null;
    readonly status: string;
  };
  readonly event: 'task.delegated' | 'task.changes_requested';
  readonly task: Pick<
    TaskView,
    | 'id'
    | 'taskNumber'
    | 'title'
    | 'description'
    | 'status'
    | 'priority'
    | 'dueAt'
    | 'mutationVersion'
  >;
  readonly feedback?: string | null;
}): Promise<boolean> {
  if (input.agent.status !== 'connected' || !input.agent.webhookUrl) {
    return false;
  }
  let safeUrl: string | null;
  try {
    safeUrl = validateAgentWebhookUrl(input.agent.webhookUrl);
  } catch {
    return false;
  }
  if (!safeUrl) return false;

  try {
    const response = await fetch(safeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Jovie-Event': input.event,
        'X-Jovie-Agent-Id': input.agent.id,
      },
      body: JSON.stringify({
        event: input.event,
        agent: { id: input.agent.id, name: input.agent.name },
        task: {
          id: input.task.id,
          taskNumber: input.task.taskNumber,
          title: input.task.title,
          description: input.task.description,
          status: input.task.status,
          priority: input.task.priority,
          dueAt: input.task.dueAt?.toISOString() ?? null,
          mutationVersion: input.task.mutationVersion ?? 1,
        },
        ...(input.feedback ? { feedback: input.feedback } : {}),
      }),
      signal: AbortSignal.timeout(4000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
