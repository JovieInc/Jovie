import { describe, expect, it, vi } from 'vitest';
import {
  dispatchAgentTaskWake,
  generateCreatorAgentToken,
  hashCreatorAgentToken,
  parseBearerAgentToken,
  validateAgentWebhookUrl,
} from './agent-token.server';

describe('agent-token.server', () => {
  it('generates prefixed tokens with deterministic SHA-256 hashes', () => {
    const first = generateCreatorAgentToken();
    const second = generateCreatorAgentToken();

    expect(first.token).toMatch(/^jva_[A-Za-z0-9_-]{32,}$/);
    expect(first.tokenPrefix).toBe(first.token.slice(0, 12));
    expect(first.tokenHash).toBe(hashCreatorAgentToken(first.token));
    expect(first.tokenHash).toHaveLength(64);
    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).not.toBe(second.tokenHash);
  });

  it('parses only well-formed Bearer jva_ tokens', () => {
    expect(parseBearerAgentToken(null)).toBeNull();
    expect(parseBearerAgentToken('')).toBeNull();
    expect(parseBearerAgentToken('Basic abc123')).toBeNull();
    expect(parseBearerAgentToken('Bearer sk_live_123')).toBeNull();
    expect(parseBearerAgentToken('Bearer jva_short')).toBeNull();

    const { token } = generateCreatorAgentToken();
    expect(parseBearerAgentToken(`Bearer ${token}`)).toBe(token);
    expect(parseBearerAgentToken(`bearer   ${token}  `)).toBe(token);
  });

  it('rejects non-HTTPS, loopback, private-network, and credentialed webhook URLs', () => {
    expect(validateAgentWebhookUrl('https://agent.example.com/hook')).toBe(
      'https://agent.example.com/hook'
    );
    expect(validateAgentWebhookUrl('')).toBeNull();
    expect(validateAgentWebhookUrl(null)).toBeNull();

    expect(() =>
      validateAgentWebhookUrl('http://agent.example.com/hook')
    ).toThrow(/https/i);

    for (const blocked of [
      'https://localhost/hook',
      'https://127.0.0.1/hook',
      'https://10.0.0.5/hook',
      'https://172.16.0.1/hook',
      'https://192.168.1.4/hook',
      'https://169.254.169.254/latest/meta-data/',
      'https://[::1]/hook',
      'https://service.internal/hook',
      'https://printer.local/hook',
    ]) {
      expect(
        () => validateAgentWebhookUrl(blocked),
        `expected ${blocked} to be rejected`
      ).toThrow(/private or local network/i);
    }

    expect(() =>
      validateAgentWebhookUrl(
        `https://${'user'}${':'}${'pass'}${'@'}agent.example.com/hook`
      )
    ).toThrow(/credentials/i);
  });

  it('swallows invalid webhook URLs without calling fetch and posts structured wake payloads for valid URLs', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 200 }));

    const sampleTask = {
      id: 'task-1',
      taskNumber: 42,
      title: 'Ship landing page',
      description: 'Update hero',
      priority: 'high' as const,
      dueAt: new Date('2026-12-05T00:00:00.000Z'),
      status: 'todo' as const,
      mutationVersion: 3,
    };

    const blockedResult = await dispatchAgentTaskWake({
      agent: {
        id: 'agent-1',
        name: 'Claude Code',
        webhookUrl: 'https://127.0.0.1/hook',
        status: 'connected',
      },
      event: 'task.delegated',
      task: sampleTask,
    });
    expect(blockedResult).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    const okResult = await dispatchAgentTaskWake({
      agent: {
        id: 'agent-1',
        name: 'Claude Code',
        webhookUrl: 'https://agent.example.com/wake',
        status: 'connected',
      },
      event: 'task.delegated',
      task: sampleTask,
    });

    expect(okResult).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchSpy.mock.calls[0] ?? [];
    expect(calledUrl).toBe('https://agent.example.com/wake');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      event: 'task.delegated',
      agent: { id: 'agent-1', name: 'Claude Code' },
      task: {
        id: 'task-1',
        taskNumber: 42,
        title: 'Ship landing page',
        priority: 'high',
        mutationVersion: 3,
      },
    });

    fetchSpy.mockRestore();
  });
});
