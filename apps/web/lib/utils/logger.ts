import { getWorktreeIdentity } from '@/lib/observability/worktree-runtime';
import { writeServerLog } from './server-log';

const nodeEnv = process.env.NODE_ENV ?? 'development';
const vercelEnv = process.env.VERCEL_ENV;
const isTest = nodeEnv === 'test';
const isDev = nodeEnv !== 'production' && !isTest;
const isPreview = vercelEnv === 'preview';
const active = isDev || isPreview;

function safeConsole() {
  // Ensure console exists in all environments
  return typeof console === 'undefined' ? ({} as Console) : console;
}

function formatMsg(scope: string | undefined, msg: unknown) {
  const identity = getWorktreeIdentity();
  const prefix = identity
    ? `[worktree ${identity.id} boot=${identity.boot}] `
    : '';
  return prefix + (scope ? `[${scope}] ${String(msg)}` : String(msg));
}

export const logger = {
  enabled: active,
  group(label?: string) {
    if (!active) return;
    const c = safeConsole();
    if (c.group) c.group(label ?? '');
  },
  groupCollapsed(label?: string) {
    if (!active) return;
    const c = safeConsole();
    if (c.groupCollapsed) c.groupCollapsed(label ?? '');
  },
  groupEnd() {
    if (!active) return;
    const c = safeConsole();
    if (c.groupEnd) c.groupEnd();
  },
  info(message: unknown, payload?: unknown, scope?: string) {
    if (!active) return;
    const c = safeConsole();
    c.info?.(formatMsg(scope, message), payload ?? '');
  },
  debug(message: unknown, payload?: unknown, scope?: string) {
    if (!active) return;
    const c = safeConsole();
    c.debug?.(formatMsg(scope, message), payload ?? '');
  },
  warn(message: unknown, payload?: unknown, scope?: string) {
    if (typeof window === 'undefined' && nodeEnv === 'production' && !isPreview)
      return writeServerLog('warn', message, payload, scope);
    if (!active) return;
    const c = safeConsole();
    c.warn?.(formatMsg(scope, message), payload ?? '');
  },
  error(message: unknown, payload?: unknown, scope?: string) {
    if (typeof window === 'undefined' && nodeEnv === 'production' && !isPreview)
      return writeServerLog('error', message, payload, scope);
    if (!active) return;
    const c = safeConsole();
    c.error?.(formatMsg(scope, message), payload ?? '');
  },
};
