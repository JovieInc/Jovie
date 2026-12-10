import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  COPY_LINT_V2_FROM,
  changelogWritingProblems,
  customerNoteCopyProblems,
  LEAD_MAX,
  lintCustomerNoteWriting,
} from '../changelog-filter-rules.mjs';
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

describe('changelog writing corpus (deterministic layer)', () => {
  it('has good cases and planted bad cases for deterministic rules', () => {
    expect(
      corpus.filter(entry => entry.expect === 'pass').length
    ).toBeGreaterThanOrEqual(8);
    expect(
      corpus.filter(entry => entry.catch === 'lint').length
    ).toBeGreaterThanOrEqual(8);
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

describe('publisher writing gate', () => {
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
  it('keeps publication receipts and failure remediation without judge credentials', () => {
    const controller = repoFile('.github/workflows/production-controller.yml');
    const changelogJobs = controller.slice(
      controller.indexOf('\n  publish-customer-changelog:'),
      controller.indexOf('\n  changelog-staleness:')
    );
    expect(changelogJobs).toContain('/customer-changelog/writing-eval.json');
    expect(changelogJobs).toContain(
      'REMEDIATION_CONCLUSION: ${{ needs.publish-customer-changelog.result }}'
    );
    expect(changelogJobs).not.toMatch(
      /VERCEL_OIDC_TOKEN|judge-oidc|writing_judge/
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
