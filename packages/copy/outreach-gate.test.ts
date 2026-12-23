import { describe, expect, it, vi } from 'vitest';
import type { JudgeTransport } from './judge';
import {
  buildRecipientPersona,
  type OutreachGateResult,
  type OutreachRewrite,
  parseSimulatedAnswer,
  resolveSimulatorRoster,
  runSimulatedYesGate,
  selectSimulator,
} from './outreach-gate';
import {
  countOutreachWords,
  lintOutreach,
  type OutreachDraft,
} from './outreach-lint';
import {
  calibratePassYes,
  outreachBrierScore,
  summarizeSimulatedYes,
} from './outreach-metrics';

const ROSTER = [
  'zai/glm-5.3',
  'anthropic/claude-sonnet-5.5',
  'openai/gpt-6.1-sol',
];

const persona = buildRecipientPersona({
  name: 'Mara Lane',
  facts: [
    {
      text: 'Her newest single "Glass Harbor" came out in November 2026.',
      sourceUrl: 'https://example.com/releases',
    },
    { text: 'She has 14 releases.', sourceUrl: 'https://example.com/catalog' },
  ],
});

const good: OutreachDraft = {
  subject: 'Glass Harbor',
  body: 'Hey Mara,\n\nI made a page for "Glass Harbor" with your 14 releases.\n\nWant it?\nhttps://jov.ie/claim/x\n\nTim',
  writerModel: 'jovie/cold-template',
};
const noAsk: OutreachDraft = {
  ...good,
  body: 'Hey Mara,\n\nI made a page for "Glass Harbor".\nhttps://jov.ie/claim/x\n\nTim',
};

const answering =
  (yesFor: (sample: number) => boolean): JudgeTransport =>
  async ({ prompt }) => {
    const moment = prompt.match(/MOMENT: (.*)/)?.[1] ?? '';
    const sample = [
      'between sessions',
      'skeptical',
      'long day',
      'pitched',
      'good mood',
    ].findIndex(word => moment.includes(word));
    return JSON.stringify({
      answer: yesFor(sample) ? 'yes' : 'no',
      reason: 'r',
      objection: yesFor(sample) ? '' : 'say what it costs',
    });
  };

describe('lintOutreach', () => {
  it('passes one binary ask under the cap', () => {
    const result = lintOutreach(good, {
      facts: persona?.facts.map(f => f.text),
    });
    expect(result.findings).toEqual([]);
    expect(result.ask).toBe('Want it?');
  });

  it.each([
    ['no-ask', noAsk.body],
    ['multiple-asks', 'Want it? Can we talk Friday?'],
    ['non-binary-ask', 'What do you think?'],
    ['non-binary-ask', 'Tuesday or Thursday?'],
    ['non-binary-ask', 'Let me know if this helps.'],
    ['multiple-asks', 'Want it? Let me know.'],
  ])('%s: %s', (rule, body) => {
    expect(lintOutreach({ body }).findings.map(f => f.rule)).toContain(rule);
  });

  it('treats "or not" as binary', () => {
    expect(lintOutreach({ body: 'Want it or not?' }).ask).toBe(
      'Want it or not?'
    );
  });

  it('counts words without URLs and caps at 90', () => {
    expect(countOutreachWords('Want it? https://jov.ie/a/b/c')).toBe(2);
    const long = `${'word '.repeat(90)}.\nWant it?`;
    expect(lintOutreach({ body: long }).findings.map(f => f.rule)).toEqual([
      'over-length',
    ]);
  });

  it('blocks numbers the facts do not state, ignoring URLs', () => {
    const rules = (body: string) =>
      lintOutreach({ body }, { facts: ['She has 14 releases.'] }).findings.map(
        f => f.rule
      );
    expect(rules('Your 14 releases are on it. Want it?')).toEqual([]);
    expect(rules('It gets 3x more pre-saves. Want it?')).toEqual([
      'unsourced-number',
    ]);
    expect(rules('Want it? https://jov.ie/claim/123')).toEqual([]);
  });

  it('applies the founder-tim copy rules', () => {
    expect(
      lintOutreach({ body: 'Built with Jovie. Want it?' }).findings.map(
        f => f.rule
      )
    ).toContain('badge-attribution');
  });
});

describe('buildRecipientPersona', () => {
  it('keeps only facts with a public source', () => {
    const built = buildRecipientPersona({
      name: 'Ada',
      facts: [
        { text: 'Sourced', sourceUrl: 'https://example.com' },
        { text: 'Unsourced' },
        { text: 'Private', sourceUrl: 'crm://lead/1' },
      ],
    });
    expect(built?.facts.map(f => f.text)).toEqual(['Sourced']);
  });

  it('returns null with nothing sourced', () => {
    expect(buildRecipientPersona({ name: 'Ada', facts: [{ text: 'x' }] })).toBe(
      null
    );
  });
});

describe('parseSimulatedAnswer fails closed', () => {
  it.each(['not json', '{"answer":"maybe"}', '{"answer":true}', ''])(
    '%s',
    raw => expect(parseSimulatedAnswer(raw).yes).toBe(false)
  );
  it('reads an explicit yes', () => {
    expect(parseSimulatedAnswer('ok {"answer":"Yes"}').yes).toBe(true);
  });
});

describe('selectSimulator', () => {
  it('never picks the writer family', () => {
    expect(selectSimulator(ROSTER, 'zai/glm-5.3-flash')).toBe(
      'anthropic/claude-sonnet-5.5'
    );
    expect(selectSimulator(ROSTER, 'jovie/cold-template')).toBe('zai/glm-5.3');
  });
});

describe('resolveSimulatorRoster', () => {
  it('resolves families to their latest member and skips unknown ones', () => {
    expect(
      resolveSimulatorRoster({
        families: {
          'zai:glm': { latest: 'glm-9', gatewayPrefix: 'zai/' },
          'openai:sol': { latest: 'gpt-9-sol' },
        },
      })
    ).toEqual(['zai/glm-9']);
  });
});

describe('runSimulatedYesGate', () => {
  const rewriteTo = (...drafts: OutreachDraft[]) =>
    vi.fn<OutreachRewrite>(async () => drafts.shift() ?? noAsk);

  it('passes 4 of 5 on the first draft with five samples', async () => {
    const transport = vi.fn(answering(sample => sample !== 1));
    const result = await runSimulatedYesGate({
      simulators: ROSTER,
      draft: good,
      persona,
      transport,
      rewrite: rewriteTo(),
    });
    expect(result.status).toBe('pass');
    expect(result.firstDraftPass).toBe(true);
    expect(result.simulatedYesRate).toBe(0.8);
    expect(transport).toHaveBeenCalledTimes(5);
    expect(transport.mock.calls[0]?.[0].model).toBe('zai/glm-5.3');
  });

  it('rewrites on 3 of 5 and passes the rewrite', async () => {
    let calls = 0;
    const transport: JudgeTransport = async args => {
      calls++;
      return answering(sample => calls > 5 || sample < 3)(args);
    };
    const rewrite = rewriteTo(good);
    const result = await runSimulatedYesGate({
      simulators: ROSTER,
      draft: good,
      persona,
      transport,
      rewrite,
    });
    expect(result.status).toBe('pass');
    expect(result.firstDraftPass).toBe(false);
    expect(result.rounds).toHaveLength(2);
    expect(rewrite.mock.calls[0]?.[0].critique).toContain('say what it costs');
  });

  it('drops the lead after three failed rewrites', async () => {
    const rewrite = rewriteTo(noAsk, noAsk, noAsk);
    const result = await runSimulatedYesGate({
      simulators: ROSTER,
      draft: noAsk,
      persona,
      transport: answering(() => true),
      rewrite,
    });
    expect(result.status).toBe('drop');
    expect(result.rounds).toHaveLength(4);
    expect(rewrite).toHaveBeenCalledTimes(3);
  });

  it('drops a lead with no sourced facts without calling a model', async () => {
    const transport = vi.fn(answering(() => true));
    const result = await runSimulatedYesGate({
      simulators: ROSTER,
      draft: good,
      persona: null,
      transport,
      rewrite: rewriteTo(),
    });
    expect(result.status).toBe('drop');
    expect(transport).not.toHaveBeenCalled();
  });

  it('blocks when no other family can be seated', async () => {
    const transport: JudgeTransport = Object.assign(
      answering(() => true),
      {
        available: (model: string) => model.startsWith('zai/'),
      }
    );
    const result = await runSimulatedYesGate({
      simulators: ROSTER,
      draft: { ...good, writerModel: 'zai/glm-5.3-flash' },
      persona,
      transport,
      rewrite: rewriteTo(),
    });
    expect(result.status).toBe('blocked');
  });

  it('counts transport errors as no', async () => {
    const result = await runSimulatedYesGate({
      simulators: ROSTER,
      draft: good,
      persona,
      transport: async () => {
        throw new Error('down');
      },
      rewrite: async () => good,
      maxRewrites: 0,
    });
    expect(result.status).toBe('drop');
    expect(result.simulatedYesRate).toBe(0);
  });

  it('never loosens the bar below 4', async () => {
    const result = await runSimulatedYesGate({
      simulators: ROSTER,
      draft: good,
      persona,
      transport: answering(sample => sample < 3),
      rewrite: async () => good,
      passYes: 1,
      maxRewrites: 0,
    });
    expect(result.passYes).toBe(4);
    expect(result.status).toBe('drop');
  });
});

describe('metrics', () => {
  const gate = (
    status: OutreachGateResult['status'],
    firstDraftPass: boolean
  ) => ({ status, firstDraftPass }) as OutreachGateResult;

  it('summarizes first-draft and final pass rates, excluding blocked', () => {
    expect(
      summarizeSimulatedYes([
        gate('pass', true),
        gate('pass', false),
        gate('drop', false),
        gate('drop', false),
        gate('blocked', false),
      ])
    ).toEqual({
      drafts: 4,
      firstDraftPassRate: 0.25,
      finalPassRate: 0.5,
      dropped: 2,
      blocked: 1,
    });
  });

  it('scores calibration with Brier', () => {
    expect(outreachBrierScore([])).toBe(null);
    expect(
      outreachBrierScore([
        { simulatedYesRate: 1, positiveReply: true },
        { simulatedYesRate: 0.8, positiveReply: false },
      ])
    ).toBeCloseTo(0.32);
  });

  it('tightens only after enough generous sends, and never past 5', () => {
    const generous = Array.from({ length: 20 }, (_, i) => ({
      simulatedYesRate: 0.8,
      positiveReply: i < 4,
    }));
    expect(calibratePassYes(generous.slice(0, 19)).tightened).toBe(false);
    expect(calibratePassYes(generous)).toMatchObject({
      passYes: 5,
      tightened: true,
      positiveReplyRate: 0.2,
    });
    expect(calibratePassYes(generous, 5).passYes).toBe(5);
    const honest = generous.map(o => ({ ...o, simulatedYesRate: 0.25 }));
    expect(calibratePassYes(honest).tightened).toBe(false);
  });
});
