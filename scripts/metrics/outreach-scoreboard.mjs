export function outreachRows(outreach, known, db, timestamp) {
  const cold = value =>
    known(
      value,
      db('ovie_operating_kv cold verdicts and send cohort (7d)'),
      timestamp
    );
  const rate = (numerator, denominator) =>
    denominator && numerator != null ? numerator / denominator : null;
  return {
    'outreach.first_draft_pass_rate': cold(
      rate(outreach?.first_pass, outreach?.judged)
    ),
    'outreach.simulated_yes_pass_rate': cold(
      rate(outreach?.final_pass, outreach?.judged)
    ),
    'outreach.blocked_7d': cold(outreach?.blocked),
    'outreach.approved_sends_7d': cold(outreach?.sends),
    'outreach.positive_replies_7d': cold(outreach?.positives),
    'outreach.positive_reply_rate': cold(
      rate(outreach?.positives, outreach?.resolved)
    ),
    'outreach.simulated_yes_brier': cold(
      rate(outreach?.squared_fifths, 25 * outreach?.resolved)
    ),
  };
}
