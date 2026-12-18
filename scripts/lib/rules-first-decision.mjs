/**
 * Rules before models (JOV-17530). A decision runs its deterministic rule
 * table first; the model sees only the input no rule settles, and every such
 * input is logged as a candidate rule. A meter counts model calls per run so
 * the share of decisions made with no model call can only ratchet up.
 */

export const RULES_FIRST_SCHEMA = 'jovie.rules-first-decision/v1';

/**
 * @template I, L
 * @typedef {{ id: string, label: L, test: (input: I) => boolean, note: string }} DecisionRule
 */

/**
 * @template L
 * @typedef {{ decidedBy: 'rule', label: L, ruleId: string } | { decidedBy: 'none' }} RuleMatch
 */

/**
 * First matching rule wins; the table order is the precedence.
 * @template I, L
 * @param {readonly DecisionRule<I, L>[]} rules
 * @param {I} input
 * @returns {RuleMatch<L>}
 */
export function matchRules(rules, input) {
  for (const rule of rules) {
    if (rule.test(input)) {
      return { decidedBy: 'rule', label: rule.label, ruleId: rule.id };
    }
  }
  return { decidedBy: 'none' };
}

/**
 * Per-run counter of rule-settled decisions, model calls and candidate rules.
 * @param {{ scope: string }} options
 */
export function createDecisionMeter({ scope }) {
  /** @type {Map<string, number>} */
  const byRule = new Map();
  /** @type {{ key: string, label: unknown }[]} */
  const candidates = [];
  let ruleDecisions = 0;
  let modelCalls = 0;
  let unresolved = 0;
  return {
    /** @param {string} ruleId */
    recordRule(ruleId) {
      ruleDecisions += 1;
      byRule.set(ruleId, (byRule.get(ruleId) ?? 0) + 1);
    },
    /** @param {string} key @param {unknown} label */
    recordModel(key, label) {
      modelCalls += 1;
      candidates.push({ key, label });
    },
    /** @param {string} key */
    recordUnresolved(key) {
      unresolved += 1;
      candidates.push({ key, label: null });
    },
    snapshot() {
      const total = ruleDecisions + modelCalls + unresolved;
      return {
        schema: RULES_FIRST_SCHEMA,
        scope,
        total,
        ruleDecisions,
        modelCalls,
        unresolved,
        noModelShare: total === 0 ? 1 : ruleDecisions / total,
        byRule: Object.fromEntries(byRule),
        candidates: [...candidates],
      };
    },
  };
}

/**
 * Settle one input: rule table first, then the model when no rule matches.
 * A missing or failing model leaves the decision unresolved rather than
 * guessing a route.
 * @template I, L
 * @param {{
 *   rules: readonly DecisionRule<I, L>[],
 *   input: I,
 *   key: string,
 *   meter: ReturnType<typeof createDecisionMeter>,
 *   model?: (input: I) => Promise<L>,
 * }} options
 * @returns {Promise<{ decidedBy: 'rule', label: L, ruleId: string } | { decidedBy: 'model', label: L } | { decidedBy: 'unresolved', reason: string }>}
 */
export async function decideRulesFirst({ rules, input, key, meter, model }) {
  const match = matchRules(rules, input);
  if (match.decidedBy === 'rule') {
    meter.recordRule(match.ruleId);
    return match;
  }
  if (!model) {
    meter.recordUnresolved(key);
    return { decidedBy: 'unresolved', reason: 'no_rule_no_model' };
  }
  let label;
  try {
    label = await model(input);
  } catch {
    meter.recordUnresolved(key);
    return { decidedBy: 'unresolved', reason: 'model_failed' };
  }
  meter.recordModel(key, label);
  return { decidedBy: 'model', label };
}
