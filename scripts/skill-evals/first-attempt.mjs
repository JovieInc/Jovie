const domains = new Map([
  ['stripe-delivery', 'engineering'],
  ['profile-action', 'creative'],
  ['music-headline', 'creative'],
]);

export function isOutcome(name) {
  return domains.has(name);
}

export function outcomeDomain(task) {
  const rule = task?.expect?.find(item => isOutcome(item?.outcome));
  return domains.get(rule?.outcome);
}

function isPass(grade) {
  return grade?.pass === true && !grade.error;
}

// The task list fixes the denominator. Missing first attempts count as misses.
export function firstAttemptSummary(tasks, results, scoreBlind) {
  const pairs = [];
  for (const task of tasks) {
    const domain = outcomeDomain(task);
    if (!domain) continue;
    const row = results.find(r => r.id === task.id && r.attempt === 1);
    if (scoreBlind) {
      const scores = row && scoreBlind(row);
      pairs.push({ domain, A: scores?.a === 1, B: scores?.b === 1 });
    } else {
      pairs.push({
        domain,
        with: isPass(row?.with),
        without: isPass(row?.without),
      });
    }
  }
  if (!pairs.length) return {};

  function tally(rows) {
    const count = arm => {
      const passed = rows.filter(row => row[arm]).length;
      return { passed, rate: passed / rows.length };
    };
    const arms = scoreBlind
      ? { A: count('A'), B: count('B') }
      : { with: count('with'), without: count('without') };
    return { eligible: rows.length, ...arms };
  }

  /** @type {Record<string, ReturnType<typeof tally>>} */
  const byDomain = {};
  for (const domain of new Set(pairs.map(pair => pair.domain))) {
    byDomain[domain] = tally(pairs.filter(pair => pair.domain === domain));
  }
  return { firstAttempt: { ...tally(pairs), byDomain } };
}
