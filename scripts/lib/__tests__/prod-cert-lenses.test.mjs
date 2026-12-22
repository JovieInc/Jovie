import { describe, expect, it } from 'vitest';
import { fileDesignFixIssues } from '../../prod-cert.mjs';
import { buildReceipt } from '../prod-cert.mjs';

describe('two lenses: Pen drift never blocks, it files a design fix', () => {
  const at = '2026-11-28T00:00:00.000Z';
  const mk = (id, status) => ({
    id,
    status,
    startedAt: at,
    endedAt: at,
    summary: `${id} ${status}`,
  });
  it('keeps a working surface passed while its Pen match fails', () => {
    const receipt = buildReceipt({
      surface: 'landing',
      checks: [
        mk('landing-renders', 'passed'),
        mk('pen.design-exists', 'passed'),
        mk('pen.matches-production', 'failed'),
      ],
      sha: 'a'.repeat(40),
      startedAt: at,
      endedAt: at,
    });
    expect(receipt.status).toBe('passed');
    expect(receipt.checks.map(c => c.id)).toEqual(['landing-renders']);
    expect(receipt.looks.status).toBe('failed');
  });
  it('files every drifting surface on one loop issue', async () => {
    const calls = [];
    const deps = {
      upsert: async a => {
        calls.push(['upsert', a.fingerprint, a.title]);
        return { ok: true };
      },
      close: async a => {
        calls.push(['close', a.fingerprint]);
        return { ok: true };
      },
    };
    const sha = 'b'.repeat(40);
    await fileDesignFixIssues(
      [
        {
          surface: 'chat',
          sha,
          looks: {
            status: 'failed',
            checks: [mk('pen.matches-production', 'failed')],
          },
        },
        {
          surface: 'landing',
          sha,
          looks: {
            status: 'passed',
            checks: [mk('pen.matches-production', 'passed')],
          },
        },
        { surface: 'claim', sha, looks: null },
      ],
      { deps }
    );
    expect(calls).toEqual([
      [
        'upsert',
        'prod-looks',
        'Production does not match Pen (1 of 2 surfaces)',
      ],
    ]);
  });

  it('warns against matching production to a pair the manifest marks unfair', async () => {
    const sha = 'd'.repeat(40);
    const failed = surface => ({
      surface,
      sha,
      looks: {
        status: 'failed',
        checks: [mk('pen.matches-production', 'failed')],
      },
    });
    const frame = (sectionId, route, pairNote) => ({
      sectionId,
      route,
      status: 'active',
      ...(pairNote ? { pairNote } : {}),
    });
    let description = '';
    await fileDesignFixIssues([failed('chat'), failed('landing')], {
      manifest: {
        frames: [
          frame('chat/app-chat', '/app/chat', 'Light design, dark page.'),
          frame('landing/homepage', '/'),
        ],
      },
      penReceipt: null,
      queueOut: null,
      deps: {
        upsert: async a => {
          description = a.description;
          return { ok: true };
        },
      },
    });
    const [warning, drifting] = description.split('## Drifting surfaces');
    expect(warning).toContain('Do not change production to match these yet');
    expect(warning).toContain(
      '- **chat/app-chat** (/app/chat): Light design, dark page.'
    );
    expect(warning).not.toContain('landing/homepage');
    const row = surface =>
      drifting.split('\n').find(line => line.startsWith(`- **${surface}**`));
    expect(row('chat')).toContain('Do not change production yet.');
    expect(row('chat')).not.toContain('pen-refs');
    expect(row('landing')).toContain('pen-refs --surface landing');
  });

  it('keeps naming frames with no comparable design, even when everything judged matches', async () => {
    const texts = [];
    const deps = {
      upsert: async a => {
        texts.push(a.description);
        return { ok: true };
      },
      close: async a => {
        texts.push(a.comment);
        return { ok: true };
      },
    };
    const sha = 'd'.repeat(40);
    const looks = status => ({
      status,
      checks: [mk('pen.matches-production', status)],
    });
    const manifest = {
      frames: [
        {
          sectionId: 'checkout/pricing',
          route: '/pricing',
          status: 'active',
          comparable: false,
          pairNote: 'No approved dark design.',
        },
      ],
    };
    for (const status of ['failed', 'passed'])
      await fileDesignFixIssues(
        [{ surface: 'landing', sha, looks: looks(status) }],
        { deps, manifest, penReceipt: null, queueOut: null }
      );
    expect(texts).toHaveLength(2);
    for (const text of texts)
      expect(text).toContain(
        '**checkout/pricing** (/pricing): No approved dark design.'
      );
  });

  it('closes the loop issue only when every judged surface matches', async () => {
    const calls = [];
    const deps = {
      upsert: async a => {
        calls.push(['upsert', a.fingerprint]);
        return { ok: true };
      },
      close: async a => {
        calls.push(['close', a.fingerprint]);
        return { ok: true };
      },
    };
    const sha = 'c'.repeat(40);
    const passed = surface => ({
      surface,
      sha,
      looks: {
        status: 'passed',
        checks: [mk('pen.matches-production', 'passed')],
      },
    });
    await fileDesignFixIssues(
      [
        passed('chat'),
        passed('landing'),
        { surface: 'claim', sha, looks: null },
      ],
      { deps }
    );
    await fileDesignFixIssues([{ surface: 'claim', sha, looks: null }], {
      deps,
    });
    expect(calls).toEqual([['close', 'prod-looks']]);
  });
});
