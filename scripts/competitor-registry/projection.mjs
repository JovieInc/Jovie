/**
 * Default-alive projection for a competitor registry entry.
 *
 * Extends Trevor Blackwell's default-alive calculator (linked from
 * paulgraham.com/aord.html): revenue grows at a constant monthly rate and
 * fixed costs stay flat. Two curves:
 *   - flat: content cost stays a fixed share of revenue.
 *   - declining: content cost per unit falls with two compounding factors,
 *     AI price-performance progress and learning from scale.
 *
 * Pure and deterministic: the same entry and dials always give the same
 * result. Inputs are plain numbers; sources and labels live in the registry.
 */

export const DEFAULT_MONTHS = 36;

/** Monthly growth rate equivalent to an annual growth rate. */
export function monthlyGrowth(annual) {
  return Math.pow(1 + annual, 1 / 12) - 1;
}

/**
 * Fixed monthly cost. If an observed margin is given, fixed cost is the
 * residual that reconciles the cost shares with that margin; otherwise the
 * entry's fixed share of starting revenue is used.
 */
export function fixedMonthly(inputs) {
  const r0 = inputs.revenueAnnual / 12;
  const variable =
    inputs.storeShare + inputs.marketingShare + inputs.contentShare;
  if (typeof inputs.margin === 'number') {
    const share = 1 - variable - inputs.margin;
    return { fixed: Math.max(0, share) * r0, inconsistent: share < 0 };
  }
  return { fixed: (inputs.fixedShare ?? 0) * r0, inconsistent: false };
}

/** AI factor: only the AI-exposed share of content cost falls with AI prices. */
export function aiFactor(months, aiShare, llmAnnualDecline) {
  return 1 - aiShare + aiShare * Math.pow(1 - llmAnnualDecline, months / 12);
}

/**
 * Scale factor (Wright's law): unit cost falls by the learning rate for each
 * doubling of cumulative output. Cumulative output starts at one year of
 * revenue, so the factor is 1 at month 0 and never rises.
 */
export function scaleFactor(cumulativeRatio, learningRate) {
  if (learningRate <= 0 || cumulativeRatio <= 1) return 1;
  return Math.pow(cumulativeRatio, Math.log2(1 - learningRate));
}

/**
 * Project one entry under one curve.
 * @param {object} inputs revenueAnnual, growthAnnual, storeShare,
 *   marketingShare, contentShare, aiShare, margin | fixedShare, cash?
 * @param {{llmAnnualDecline:number, scaleLearningRate:number}} dials
 * @param {{months?:number, curve?:'flat'|'declining'}} options
 */
export function project(
  inputs,
  dials,
  { months = DEFAULT_MONTHS, curve = 'declining' } = {}
) {
  const r0 = inputs.revenueAnnual / 12;
  const g = monthlyGrowth(inputs.growthAnnual);
  const { fixed, inconsistent } = fixedMonthly(inputs);
  const declining = curve === 'declining';
  const series = [];
  let cumulativeRevenue = inputs.revenueAnnual; // one prior year of output
  let cumulativeProfit = 0;
  let worstCumulative = 0;
  let crossoverMonth = null;
  for (let t = 0; t <= months; t++) {
    const revenue = r0 * Math.pow(1 + g, t);
    const ai = declining
      ? aiFactor(t, inputs.aiShare, dials.llmAnnualDecline)
      : 1;
    const scale = declining
      ? scaleFactor(
          cumulativeRevenue / inputs.revenueAnnual,
          dials.scaleLearningRate
        )
      : 1;
    const content = inputs.contentShare * revenue * ai * scale;
    const profit =
      revenue * (1 - inputs.storeShare - inputs.marketingShare) -
      content -
      fixed;
    if (crossoverMonth === null && profit >= 0) crossoverMonth = t;
    cumulativeProfit += profit;
    worstCumulative = Math.min(worstCumulative, cumulativeProfit);
    series.push({
      month: t,
      revenue,
      content,
      profit,
      margin: revenue > 0 ? profit / revenue : 0,
    });
    cumulativeRevenue += revenue;
  }
  const cashNeeded = -worstCumulative;
  const at = m => series[Math.min(m, months)].margin;
  let verdict;
  if (crossoverMonth === 0 && series.every(p => p.profit >= 0))
    verdict = 'alive now';
  else if (crossoverMonth === null) verdict = 'not within horizon';
  else if (typeof inputs.cash === 'number')
    verdict = inputs.cash >= cashNeeded ? 'default alive' : 'default dead';
  else verdict = 'alive if funded';
  return {
    curve,
    fixedMonthly: fixed,
    inconsistent,
    crossoverMonth,
    cashNeeded,
    margin0: at(0),
    margin12: at(12),
    margin24: at(24),
    marginEnd: at(months),
    verdict,
    series,
  };
}

/** Both curves side by side for one entry. */
export function projectBoth(inputs, dials, options = {}) {
  return {
    flat: project(inputs, dials, { ...options, curve: 'flat' }),
    declining: project(inputs, dials, { ...options, curve: 'declining' }),
  };
}

/** Median of numbers; deterministic dial calibration. */
export function median(values) {
  const v = values.filter(x => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/**
 * Dials from logged observations. Each observation has dial ('llm' or
 * 'scale') and value (annual price decline at constant quality for llm;
 * unit cost decline per doubling of output for scale, clamped to [0, 0.9]).
 * Re-run on every new observation, never on a timer.
 */
export function calibrateDials(observations) {
  const llm = median(
    observations.filter(o => o.dial === 'llm').map(o => o.value)
  );
  const scale = median(
    observations
      .filter(o => o.dial === 'scale')
      .map(o => Math.min(0.9, Math.max(0, o.value)))
  );
  return { llmAnnualDecline: llm ?? 0, scaleLearningRate: scale ?? 0 };
}
