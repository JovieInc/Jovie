import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  COPY_LINT_V2_FROM,
  changelogWritingProblems,
  customerNoteCopyProblems,
  LEAD_MAX,
  lintCustomerNoteWriting,
} from '../changelog-filter-rules.mjs';
import {
  buildJudgePrompt,
  estimateJudgeCost,
  evaluateChangelogEntry,
  gatewayJudgeTransport,
  JUDGE_DIMENSIONS,
  JUDGE_MODEL,
  parseJudgeVerdict,
  scoreCalibration,
  storyEntry,
  storyEvidence,
  writingPublicationDecision,
} from '../changelog-writing-judge.mjs';
import {
  renderEntryCopy,
  renderedCustomerEntries,
} from '../customer-changelog-editorial.mjs';

const corpus = JSON.parse(
  readFileSync(
    new URL('./fixtures/changelog-writing-corpus.json', import.meta.url),
    'utf8'
  )
).cases;
const repoFile = path =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

const verdict = (score = 9, confidence = 0.9) =>
  JSON.stringify({
    scores: Object.fromEntries(JUDGE_DIMENSIONS.map(name => [name, score])),
    confidence,
    critique: [],
  });
const fixed = text => async () => ({ text, usage: null });

describe('changelog writing corpus (deterministic layer)', () => {
  it('has good cases and planted bad cases for both layers', () => {
    expect(
      corpus.filter(entry => entry.expect === 'pass').length
    ).toBeGreaterThanOrEqual(8);
    expect(
      corpus.filter(entry => entry.catch === 'lint').length
    ).toBeGreaterThanOrEqual(8);
    expect(
      corpus.filter(entry => entry.catch === 'judge').length
    ).toBeGreaterThanOrEqual(5);
  });
  it.each(
    corpus
      .filter(entry => entry.expect === 'pass')
      .map(entry => [entry.id, entry])
  )('good entry %s passes every rule', (_id, entry) => {
    expect(changelogWritingProblems(entry)).toEqual([]);
  });
  it.each(
    corpus
      .filter(entry => entry.catch === 'lint')
      .map(entry => [entry.id, entry])
  )('planted %s is caught by a rule', (_id, entry) => {
    expect(changelogWritingProblems(entry)).not.toEqual([]);
  });
  // These pass every rule on purpose, so only the judge can stop them.
  it.each(
    corpus
      .filter(entry => entry.catch === 'judge')
      .map(entry => [entry.id, entry])
  )('planted %s needs the judge', (_id, entry) => {
    expect(changelogWritingProblems(entry)).toEqual([]);
  });
});

describe('v2 writing rules on source markers', () => {
  const note = {
    releaseWorthy: true,
    text: 'Profile footer stays clear: It no longer overlaps events.',
  };
  it('apply from the v2 cutoff only', () => {
    expect(
      customerNoteCopyProblems(note, COPY_LINT_V2_FROM).join('\n')
    ).toContain('"no longer"');
    expect(customerNoteCopyProblems(note, '2026-11-29T23:59:59Z')).toEqual([]);
  });
  it('report a fix once when v1 already caught it', () => {
    const problems = customerNoteCopyProblems(
      { releaseWorthy: true, text: 'Steady composer: It no longer crashes.' },
      COPY_LINT_V2_FROM
    );
    expect(problems.join('\n')).toContain('"no longer crashes"');
    expect(problems.some(problem => problem.startsWith('"no longer":'))).toBe(
      false
    );
  });
  it('flag a long, run-on or dashed lead', () => {
    expect(
      lintCustomerNoteWriting(
        `Faster pages: ${'Pages open sooner. '.repeat(3).trim()}`
      ).join('\n')
    ).toContain('3 sentences');
    expect(
      changelogWritingProblems({
        headline: 'Faster pages',
        lead: `${'a'.repeat(LEAD_MAX)} words.`,
      }).join('\n')
    ).toContain(`max ${LEAD_MAX}`);
    expect(
      changelogWritingProblems({
        headline: 'Faster pages',
        lead: 'Pages open sooner - on phones.',
      })
    ).not.toEqual([]);
  });
  it('accept hyphenated words and a headline-only entry', () => {
    expect(
      changelogWritingProblems({
        headline: 'Sign-in codes arrive by email',
        lead: '',
      })
    ).toEqual([]);
  });
});

describe('writing judge contract', () => {
  it('passes only a complete, confident verdict over the bar', () => {
    expect(parseJudgeVerdict(verdict()).pass).toBe(true);
    expect(parseJudgeVerdict(verdict(6)).failing).toEqual([
      ...JUDGE_DIMENSIONS,
    ]);
    expect(parseJudgeVerdict(verdict(9, 0.2)).pass).toBe(false);
    expect(parseJudgeVerdict('not json').pass).toBe(false);
    expect(
      parseJudgeVerdict('{"scores":{"outcome":"10"},"confidence":1}').pass
    ).toBe(false);
    expect(parseJudgeVerdict(`Here you go: ${verdict()} done`).pass).toBe(true);
  });
  it('frames entry and evidence as data', () => {
    const prompt = buildJudgePrompt({
      headline: 'H',
      lead: 'L.',
      evidence: ['fact one'],
    });
    expect(prompt).toContain('- fact one');
    expect(prompt).toContain('Headline: H');
    expect(buildJudgePrompt({ headline: 'H', lead: '' })).toContain(
      'unsupported'
    );
  });
  it('blocks, never passes, without a judge or on a judge error', async () => {
    const entry = corpus[0];
    expect((await evaluateChangelogEntry(entry, null)).status).toBe('blocked');
    const failing = async () => {
      throw new Error('gateway 503');
    };
    expect((await evaluateChangelogEntry(entry, failing)).status).toBe(
      'blocked'
    );
  });
  it('needs both the rules and the judge to pass', async () => {
    const good = corpus.find(entry => entry.expect === 'pass');
    const linted = corpus.find(entry => entry.catch === 'lint');
    expect((await evaluateChangelogEntry(good, fixed(verdict()))).status).toBe(
      'pass'
    );
    expect(
      (await evaluateChangelogEntry(linted, fixed(verdict()))).status
    ).toBe('revise');
    const judged = await evaluateChangelogEntry(good, fixed(verdict(4)));
    expect(judged.status).toBe('revise');
    expect(judged.fixes.join('\n')).toContain('judge: outcome 4/10');
  });
  it('scores calibration, counting a blocked judge as a failure', () => {
    const good = { id: 'g', expect: 'pass' };
    const bad = { id: 'b', expect: 'fail' };
    expect(
      scoreCalibration([
        { entry: good, status: 'pass', fixes: [] },
        { entry: bad, status: 'revise', fixes: [] },
      ]).ok
    ).toBe(true);
    const missed = scoreCalibration([
      { entry: bad, status: 'pass', fixes: [] },
    ]);
    expect(missed.ok).toBe(false);
    expect(missed.misses[0].kind).toBe('missed-bad');
    expect(
      scoreCalibration([{ entry: bad, status: 'blocked', fixes: [] }]).ok
    ).toBe(false);
  });
  it('calls the latest Flash GLM from the model map and estimates cost', async () => {
    const families = JSON.parse(
      readFileSync(
        new URL('../../../ops/registry/capacity.json', import.meta.url),
        'utf8'
      )
    ).modelFamilies.families;
    const flash = families['zai:glm-flash'];
    expect(JUDGE_MODEL).toBe(`${flash.gatewayPrefix}${flash.latest}`);
    expect(gatewayJudgeTransport('')).toBeNull();
    const send = vi.fn(async () => verdict());
    const transport = gatewayJudgeTransport('', { send });
    const reply = await transport({ system: 'sys', prompt: 'prompt' });
    expect(send).toHaveBeenCalledWith({
      model: JUDGE_MODEL,
      system: 'sys',
      prompt: 'prompt',
    });
    expect(reply.usage.inputTokens).toBeGreaterThan(0);
    expect(
      estimateJudgeCost([
        { usage: { inputTokens: 1_000_000, outputTokens: 0 } },
      ]).dollars
    ).toBeCloseTo(flash.members.find(m => m.id === flash.latest).listPrice.in);
  });
});

describe('publisher inputs', () => {
  it('splits a story the way the page does and finds its evidence', () => {
    const story = {
      id: 's1',
      summary: 'Faster pages: Profiles open sooner.',
      sourceIds: ['JovieInc/Jovie#101@abc'],
    };
    expect(storyEntry(story)).toMatchObject({
      headline: 'Faster pages',
      lead: 'Profiles open sooner.',
    });
    const candidates = [
      {
        pr: {
          number: 101,
          body: `<!-- customer-changelog/v1 ${JSON.stringify({ issueId: 'JOV-1', outcomeKey: 'faster', audience: 'public', visibility: 'public', releaseWorthy: true, section: 'Changed', text: 'Faster pages: Profiles open sooner.', availability: { status: 'ga', prerequisites: [] }, evidence: [{ url: 'https://jov.ie/tim', contains: 'Get Updates' }] })} -->`,
        },
        evidenceReceipts: [{ url: 'https://jov.ie/tim', passed: true }],
      },
      {
        pr: { number: 202, body: '' },
        evidenceReceipts: [{ url: 'https://jov.ie/x', passed: true }],
      },
    ];
    expect(storyEvidence(story, candidates)).toEqual([
      'The live page https://jov.ie/tim shows "Get Updates".',
    ]);
  });
  it('runs deterministic writing rules before the release branch is written with zero runtime LLM calls', () => {
    const writer = repoFile('scripts/publish-daily-changelog.mjs');
    const deterministicCheck = writer.indexOf('changelogWritingProblems({');
    expect(deterministicCheck).toBeGreaterThan(
      writer.indexOf('lintDailyDigestStories(plan.result?.stories)')
    );
    expect(deterministicCheck).toBeLessThan(
      writer.indexOf("writeFileSync('CHANGELOG.md', plan.content)")
    );
    expect(writer).not.toContain('gatewayJudgeTransport');
    expect(writer).not.toContain('evaluateChangelogEntries');
  });
});

describe('publisher decision', () => {
  const result = (id, status, lint = []) => ({ entry: { id }, status, lint });
  it('holds on a rule failure or a judge revise', () => {
    const { held, degraded } = writingPublicationDecision([
      result('ok', 'pass'),
      result('judged-bad', 'revise'),
      result('rule-bad-no-judge', 'blocked', ['lead has 3 sentences']),
    ]);
    expect(held.map(r => r.entry.id)).toEqual([
      'judged-bad',
      'rule-bad-no-judge',
    ]);
    expect(degraded).toEqual([]);
  });
  it('degrades, never passes silently, when the judge is unreachable', () => {
    const { held, degraded } = writingPublicationDecision([
      result('ok', 'pass'),
      result('no-judge', 'blocked'),
    ]);
    expect(held).toEqual([]);
    expect(degraded.map(r => r.entry.id)).toEqual(['no-judge']);
  });
  it('keeps writing_judge=ok output compatibility with production-controller without calling an LLM', () => {
    const writer = repoFile('scripts/publish-daily-changelog.mjs');
    expect(writer).toContain("'writing_judge=ok\\n'");
    const controller = repoFile('.github/workflows/production-controller.yml');
    expect(controller).toContain(
      'REMEDIATION_FINGERPRINT: production-monitor-customer-changelog-writing-judge'
    );
    expect(controller).toContain(
      'writing_judge: ${{ steps.publish.outputs.writing_judge }}'
    );
  });
});

describe('rendered entries match /changelog', () => {
  it('uses the overlay headline and keeps the approved lead', () => {
    expect(
      renderEntryCopy('Inbox: Statuses are calmer.', {
        headline: 'Calmer inbox',
      })
    ).toEqual({
      headline: 'Calmer inbox',
      lead: 'Statuses are calmer.',
    });
    expect(
      renderEntryCopy('Inbox: Statuses are calmer.', {
        headline: 'Calmer inbox',
        lead: 'New.',
      }).lead
    ).toBe('New.');
  });
  it('keeps an area label in the headline', () => {
    expect(
      renderEntryCopy('Artist profiles: the footer moved.', undefined)
    ).toEqual({
      headline: 'Artist profiles: the footer moved.',
      lead: '',
    });
  });
  it('lists every shown entry and leaves hidden ones out', () => {
    const overlay = JSON.parse(
      repoFile('apps/web/data/customer-changelog-editorial.json')
    );
    const entries = renderedCustomerEntries({
      markdown: repoFile('CHANGELOG.md'),
      overlay,
      migrations: JSON.parse(
        repoFile('apps/web/data/customer-changelog-permalink-migrations.json')
      ),
    });
    const hidden = Object.entries(overlay.entries)
      .filter(([, edit]) => edit.hide)
      .map(([id]) => id);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some(entry => hidden.includes(entry.id))).toBe(false);
    for (const entry of entries) expect(entry.headline).toBeTruthy();
  });
});
