import { readFileSync } from 'node:fs';

function metrics(receipt) {
  if (
    receipt?.verdict !== 'pass' ||
    !Number.isFinite(receipt.eval?.score) ||
    receipt.rounds.length < 2 ||
    receipt.rounds.some(r => !r.complete)
  )
    return null;
  return {
    score: receipt.eval.score,
    rounds: receipt.rounds.length,
    material: receipt.rounds
      .flatMap(r => r.judges)
      .filter(j => j.material && j.confirmed).length,
  };
}

export function compareDirections(pairs) {
  const seen = new Set();
  const cases = pairs.map(([single, four]) => {
    const id = single?.eval?.caseHash;
    if (
      !id ||
      seen.has(id) ||
      four?.eval?.caseHash !== id ||
      single.eval.arm !== 'single' ||
      four.eval.arm !== 'four' ||
      four.directions?.ranks?.length !== 4
    ) {
      throw new Error('Expected unique matched single/four receipts');
    }
    seen.add(id);
    const baseline = metrics(single);
    const challenger = metrics(four);
    const loss =
      !baseline || !challenger
        ? 'incomplete'
        : challenger.score < baseline.score ||
            challenger.rounds > baseline.rounds ||
            challenger.material > baseline.material
          ? 'regression'
          : null;
    return { id, baseline, challenger, loss };
  });
  const promote =
    !cases.some(c => c.loss) &&
    cases.some(c => c.challenger.score > c.baseline.score);
  return { promote, cases };
}

if (import.meta.main) {
  const paths = process.argv.slice(2);
  const pairs = [];
  while (paths.length)
    pairs.push(
      paths.splice(0, 2).map(path => JSON.parse(readFileSync(path, 'utf8')))
    );
  const result = compareDirections(pairs);
  console.log(JSON.stringify(result, null, 2));
  if (!result.promote) process.exitCode = 1;
}
