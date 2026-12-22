import { describe, expect, it, vi } from 'vitest';
import capacity from '../../ops/registry/capacity.json' with { type: 'json' };
import type { JudgeTransport } from './judge';
import {
  buildRecipientPersona,
  resolveSimulatorRoster,
  runSimulatedYesGate,
} from './outreach-gate';
import cases from './outreach-gate-eval-cases.json' with { type: 'json' };
import { lintOutreach } from './outreach-lint';

/**
 * Frozen eval for the simulated-yes gate (JOV-17768). The gate ships only
 * while every known-bad draft fails and every known-good draft passes. The
 * live simulator lane over the same cases: `pnpm copy:outreach-eval`.
 */
const WRITER = 'jovie/cold-template';
const SIMULATORS = resolveSimulatorRoster(capacity.modelFamilies);
const alwaysYes: JudgeTransport = async () => '{"answer":"yes"}';

const personaFor = (id: string) => {
  const persona = cases.personas[id as keyof typeof cases.personas];
  if (!persona) throw new Error(`unknown persona ${id}`);
  return buildRecipientPersona(persona);
};

describe('outreach simulated-yes frozen eval', () => {
  it('resolves every simulator family from the model map', () => {
    expect(SIMULATORS).toHaveLength(3);
  });

  it('covers every known-bad shape from the issue', () => {
    const rules = new Set(
      cases.cases.filter(c => c.expect === 'fail').map(c => c.rule)
    );
    for (const rule of [
      'multiple-asks',
      'non-binary-ask',
      'over-length',
      'unsourced-number',
    ])
      expect(rules).toContain(rule);
    expect(cases.cases.some(c => c.expect === 'pass')).toBe(true);
  });

  it.each(cases.cases.filter(c => c.rule === 'simulated-no'))(
    'simulator-only bad $id passes lint and drops on simulated noes',
    async testCase => {
      const persona = personaFor(testCase.persona);
      const draft = { ...testCase.draft, writerModel: WRITER };
      const transport = vi.fn<JudgeTransport>(
        async () => '{"answer":"no","objection":"who are you?"}'
      );
      const result = await runSimulatedYesGate({
        simulators: SIMULATORS,
        draft,
        persona,
        transport,
        rewrite: async ({ previous }) => previous,
      });
      expect(result.rounds[0]?.lint.findings).toEqual([]);
      expect(result.status).toBe('drop');
      expect(result.rounds).toHaveLength(4);
      expect(transport).toHaveBeenCalledTimes(20);
    }
  );

  it.each(
    cases.cases.filter(c => c.expect === 'fail' && c.rule !== 'simulated-no')
  )(
    'known-bad $id fails on $rule and never reaches the simulator',
    async testCase => {
      const persona = personaFor(testCase.persona);
      const draft = { ...testCase.draft, writerModel: WRITER };
      expect(
        lintOutreach(draft, {
          facts: persona?.facts.map(fact => fact.text),
        }).findings.map(finding => finding.rule)
      ).toContain(testCase.rule);
      const transport = vi.fn(alwaysYes);
      const result = await runSimulatedYesGate({
        simulators: SIMULATORS,
        draft,
        persona,
        transport,
        rewrite: async ({ previous }) => previous,
      });
      expect(result.status).toBe('drop');
      expect(transport).not.toHaveBeenCalled();
    }
  );

  it.each(cases.cases.filter(c => c.expect === 'pass'))(
    'known-good $id passes on the first draft',
    async testCase => {
      const persona = personaFor(testCase.persona);
      const draft = { ...testCase.draft, writerModel: WRITER };
      const rewrite = vi.fn(async () => draft);
      const result = await runSimulatedYesGate({
        simulators: SIMULATORS,
        draft,
        persona,
        transport: alwaysYes,
        rewrite,
      });
      expect(result.rounds[0]?.lint.findings).toEqual([]);
      expect(result.status).toBe('pass');
      expect(rewrite).not.toHaveBeenCalled();
    }
  );
});
