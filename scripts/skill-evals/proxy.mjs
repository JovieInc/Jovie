import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { callRelay, routeFor } from '../output-quality/judge-core.mjs';
import {
  buildPrompt,
  grade,
  ROUTE_ID,
  runRelay,
  summarizePairs,
} from './live.mjs';

export function digest(input) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

export function green(receipt) {
  if (
    receipt?.status !== 'executed' ||
    receipt.proxy !== true ||
    !['earns-its-place', 'inconclusive'].includes(receipt.verdict) ||
    receipt.route !== ROUTE_ID ||
    !receipt.results?.length ||
    receipt.results.length !== receipt.tasks * 3
  )
    return false;
  for (let index = 0; index < receipt.results.length; index += 3) {
    const pairs = receipt.results.slice(index, index + 3);
    if (
      pairs.some(
        (pair, index) =>
          pair.attempt !== index + 1 ||
          pair.id !== pairs[0].id ||
          typeof pair.with?.pass !== 'boolean' ||
          typeof pair.without?.pass !== 'boolean'
      )
    )
      return false;
    const { summary } = summarizePairs(pairs);
    if (summary.with < 2 / 3 || summary.lift < 0) return false;
  }
  const { summary, verdict } = summarizePairs(receipt.results);
  return (
    verdict === receipt.verdict &&
    summary.lift === receipt.summary?.lift &&
    summary.lift >= 0
  );
}

export async function proxyPass({
  rows,
  head,
  limit,
  file,
  run = runRelay,
  previous = [],
  now = () => new Date().toISOString(),
}) {
  const model =
    routeFor(ROUTE_ID).models.find(id => id.includes('flash')) ??
    routeFor(ROUTE_ID).model;
  const calls = rows.reduce((total, row) => total + row.tasks.length * 6, 0);
  if (!Number.isSafeInteger(limit) || calls > limit)
    throw new Error(`Need ${calls} calls; cap ${limit}`);
  const results = [];
  for (const row of rows) {
    const source = row.text ?? readFileSync(row.path, 'utf8');
    const skillText =
      row.name === 'design-system' && !row.text
        ? `${source}\n\n${readFileSync(join(dirname(row.path), 'guides/components.md'), 'utf8')}`
        : source;
    const fingerprint = digest([model, skillText, row.tasks]);
    const prior = [...previous]
      .reverse()
      .find(
        r =>
          r.skill === row.name &&
          r.repo === row.repo &&
          r.fingerprint === fingerprint &&
          r.head === head
      );
    if (prior) {
      results.push(prior);
      continue;
    }
    if (
      run === runRelay &&
      process.env.SKILL_EVAL_FUNDING !== 'approved-metered'
    )
      throw new Error(
        'Workers AI is metered. Approval required before spending.'
      );
    const pairs = [];
    let costUsd = 0;
    for (const task of row.tasks) {
      const requests = [];
      for (let attempt = 1; attempt <= 3; attempt++) {
        const pair = { id: task.id, attempt };
        pairs.push(pair);
        for (const side of attempt === 2
          ? ['without', 'with']
          : ['with', 'without']) {
          const prompt = buildPrompt({
            task: task.prompt,
            skillText: side === 'with' ? skillText : '',
          });
          requests.push(async () => {
            const response = await run({
              model,
              prompt,
              call: options =>
                callRelay({
                  ...options,
                  maxAttempts: 1,
                  reasoningEffort: 'low',
                  maxTokens: 4096,
                }),
            });
            if (!response.text.trim()) throw new Error('Empty answer');
            costUsd += response.costUsd;
            const scored = grade(response, task.expect);
            pair[side] = {
              pass: scored.pass,
              failed: scored.checks.flatMap((c, i) => (c.ok ? [] : [i])),
            };
          });
        }
      }
      try {
        await Promise.all(requests.map(request => request()));
      } catch (error) {
        const reason = String(error).match(
          /402|insufficient|credit|budget|allocation/i
        )
          ? 'funding'
          : (String(error).match(/relay \d{3}/)?.[0] ?? 'incomplete response');
        throw new Error(`${row.name}: ${reason}; no receipt`);
      }
    }
    const receipt = {
      head,
      repo: row.repo,
      skill: row.name,
      model,
      route: ROUTE_ID,
      proxy: true,
      fingerprint,
      status: 'executed',
      ranAt: now(),
      tasks: row.tasks.length,
      costUsd,
      results: pairs,
      ...summarizePairs(pairs),
    };
    const passed = green(receipt);
    const record = { ...receipt, green: passed, job: passed ? null : 'repair' };
    appendFileSync(file, `${JSON.stringify(record)}\n`);
    results.push(record);
  }
  return results;
}
