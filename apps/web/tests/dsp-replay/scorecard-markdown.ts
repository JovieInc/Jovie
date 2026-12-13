/**
 * The human-readable scorecard: one Markdown document per run, byte-identical
 * for two runs of the same corpus and seed.
 */

import { metric, normalizeMetric } from './scorecard-metrics';
import { METRIC_SPECS } from './scorecard-spec';
import type { MetricValue, Scorecard } from './scorecard-types';

function formatMetric(metricValue: MetricValue): string {
  if (!metricValue.measured || metricValue.value === null) return 'n/a';
  const value = metricValue.value;
  return Number.isInteger(value) ? String(value) : value.toFixed(3);
}

function normalizedCell(metricValue: MetricValue): string {
  const normalized = normalizeMetric(metricValue);
  return normalized === null ? 'n/a' : normalized.toFixed(2);
}

export function renderMarkdown(
  scorecard: Scorecard,
  meta: {
    readonly corpusId: string;
    readonly seed: string;
    readonly gitSha?: string | null;
    readonly caseCount?: number;
  }
): string {
  const lines: string[] = [];
  lines.push(`# DSP replay scorecard — ${meta.corpusId}`);
  lines.push('');
  lines.push(
    `seed \`${meta.seed}\` · ${meta.caseCount ?? scorecard.caseCount} cases · composite ${
      scorecard.composite === null ? 'n/a' : scorecard.composite.toFixed(3)
    } · guardrails ${
      scorecard.guardrailsTripped.length === 0
        ? 'clear'
        : `TRIPPED: ${scorecard.guardrailsTripped.join(', ')}`
    }`
  );
  lines.push('');
  lines.push('| Pillar | Score | Metrics measured |');
  lines.push('| --- | --- | --- |');
  for (const pillar of ['A', 'B', 'C', 'D'] as const) {
    const value = scorecard.pillars[pillar];
    const names = {
      A: 'Resolve accuracy',
      B: 'Breadth & reliability',
      C: 'Speed',
      D: 'API hygiene & cost',
    };
    lines.push(
      `| ${names[pillar]} (${pillar}) | ${value.score === null ? 'n/a' : value.score.toFixed(3)} | ${value.measuredMetrics}${value.partial ? ' (partial)' : ''} |`
    );
  }
  lines.push('');
  for (const pillar of ['A', 'B', 'C', 'D'] as const) {
    lines.push(`## ${pillar}`);
    lines.push('');
    lines.push('| Metric | Value | Target | Normalized |');
    lines.push('| --- | --- | --- | --- |');
    for (const entry of METRIC_SPECS.filter(
      specEntry => specEntry.pillar === pillar
    )) {
      const current = scorecard.metrics[entry.id] ?? metric(entry, null);
      lines.push(
        `| ${entry.id} ${entry.label} | ${formatMetric(current)} | ${entry.direction === 'higher' ? '>=' : '<='} ${entry.target} | ${normalizedCell(current)} |`
      );
    }
    lines.push('');
  }
  lines.push('## Per stratum');
  lines.push('');
  lines.push('| Stratum | Cases | A1 | Calls/resolve |');
  lines.push('| --- | --- | --- | --- |');
  for (const [stratum, entry] of Object.entries(scorecard.strata)) {
    lines.push(
      `| ${stratum} | ${entry.cases} | ${formatMetric(entry.A1)} | ${formatMetric(entry.callsPerResolve)} |`
    );
  }
  lines.push('');
  lines.push('## Guardrails');
  lines.push('');
  lines.push('| Guardrail | Condition | State | Detail |');
  lines.push('| --- | --- | --- | --- |');
  for (const guardrail of scorecard.guardrails) {
    lines.push(
      `| ${guardrail.id} | ${guardrail.condition} | ${guardrail.tripped ? 'TRIPPED' : 'clear'} | ${guardrail.detail} |`
    );
  }
  if (scorecard.notes.length) {
    lines.push('');
    lines.push('## Notes');
    lines.push('');
    for (const note of scorecard.notes) lines.push(`- ${note}`);
  }
  lines.push('');
  return lines.join('\n');
}
