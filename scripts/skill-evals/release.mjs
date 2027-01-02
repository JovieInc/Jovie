import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectCatalogVisibleSkills } from '../skill-catalog.mjs';
import { coveredSkills, releaseCases } from './coverage.mjs';
import { buildPrompt, grade, summarizePairs } from './live.mjs';
import { loadCases } from './route.mjs';

export const pins = [
  'apps/web/lib/ai/routing.json',
  'scripts/lanes/providers.json',
  'scripts/lanes/reason.json',
  'ops/models/task-registry.json',
  'ops/registry/capacity.json',
  'scripts/backlog-orchestrator/config/model-registry.json',
];

export function changedModels(before, after) {
  const changes = new Set();
  function visit(old, next) {
    if (!next || typeof next !== 'object') return;
    for (const [key, value] of Object.entries(next)) {
      if (
        ['model', 'currentModel', 'models', 'latest'].includes(key) &&
        !(
          key === 'models' &&
          Array.isArray(value) &&
          value.some(item => typeof item === 'object')
        )
      ) {
        for (const [i, model] of [value].flat().entries()) {
          if (
            typeof model === 'string' &&
            model &&
            model !== [old?.[key]].flat()[i]
          )
            changes.add(model);
        }
      } else if (Array.isArray(next) && value?.id) {
        visit(
          old?.find(entry => entry.id === value.id),
          value
        );
      } else visit(old?.[key], value);
    }
  }
  visit(before, after);
  return [...changes];
}

export function releaseModels(base, head) {
  const read = revision => {
    if (!/^[a-f0-9]{40}$/.test(revision))
      throw new Error('Expected commit SHA');
    return pins.map(path => {
      const data = JSON.parse(
        execFileSync('git', ['show', `${revision}:${path}`], {
          encoding: 'utf8',
        })
      );
      return path === 'ops/registry/capacity.json'
        ? data.modelFamilies?.families
        : data;
    });
  };
  return changedModels(read(base), read(head));
}

export function privateSkills(privateRoot) {
  const catalog = ['skills', 'apps/summer/agent/skills'].flatMap(dir =>
    readdirSync(join(privateRoot, dir), { withFileTypes: true })
      .filter(
        entry =>
          entry.isDirectory() &&
          readdirSync(join(privateRoot, dir, entry.name)).includes('SKILL.md')
      )
      .map(({ name }) => ({
        name,
        paths: [join(privateRoot, dir, name, 'SKILL.md')],
      }))
  );
  const privateCases = JSON.parse(
    readFileSync(join(privateRoot, 'scripts/skill-cases.json'), 'utf8')
  );
  return coveredSkills(catalog, [], privateCases).map(row => ({
    ...row,
    repo: 'summer-config',
  }));
}

export function fleet(privateRoot) {
  return [
    ...coveredSkills(
      collectCatalogVisibleSkills(),
      loadCases(),
      releaseCases()
    ).map(row => ({ ...row, repo: 'jovie' })),
    ...privateSkills(privateRoot),
  ];
}

export function rank(skills, usage, history) {
  return skills
    .map(({ repo, name, impact, category, tasks, path }) => {
      const count = usage[name] ?? 0;
      if (!Number.isSafeInteger(count) || count < 0)
        throw new Error('Invalid usage');
      const last = history
        .filter(
          row =>
            row.skill === name && row.repo === repo && row.status === 'executed'
        )
        .sort((a, b) => b.ranAt.localeCompare(a.ranAt))[0];
      return {
        repo,
        name,
        category,
        count,
        impact,
        score: (count + 1) * impact,
        hasEval: tasks.length > 0,
        proxy: last ? Boolean(last.proxy) : null,
        green: last?.green ?? null,
        verdict: last?.verdict ?? null,
        ranAt: last?.ranAt ?? null,
        path,
        tasks,
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.name === 'frontend-skill') -
          Number(a.name === 'frontend-skill') ||
        a.name.localeCompare(b.name)
    );
}

export function inventory(rows) {
  return rows.map(({ path, tasks, ...fields }) => fields);
}

export async function runRelease({
  rows,
  model,
  history,
  transport,
  save,
  now,
}) {
  const calls = rows.reduce((sum, row) => sum + 6 * row.tasks.length, 0);
  const funding = /^(openai\/)?(gpt-|codex-)/.test(model)
    ? 'included-codex'
    : /^(anthropic\/)?claude-/.test(model)
      ? 'claude-credits'
      : null;
  const plan = { model, calls, funding };
  if (!transport) return { status: 'dry-run', ...plan };
  const budget = funding && (await transport.reserve(plan));
  if (
    !budget ||
    budget.model !== model ||
    budget.funding !== funding ||
    budget.calls !== calls ||
    budget.overage !== false
  ) {
    await save({ status: 'spending-ask', ...plan });
    return { status: 'blocked', ...plan };
  }
  for (const row of rows) {
    const skillText = readFileSync(row.path, 'utf8');
    const results = [];
    for (const task of row.tasks) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        const pair = { id: task.id, attempt };
        for (const side of attempt === 2
          ? ['without', 'with']
          : ['with', 'without']) {
          const prompt = buildPrompt({
            task: task.prompt,
            skillText: side === 'with' ? skillText : '',
          });
          const answer = await transport.answer({ model, prompt, budget });
          if (answer.exhausted) {
            await save({ status: 'spending-ask', ...plan });
            return { status: 'blocked', ...plan };
          }
          if (
            answer.model !== model ||
            answer.funding !== funding ||
            answer.overage !== false ||
            !answer.text?.trim()
          )
            throw new Error('Unverified model response');
          pair[side] = { pass: grade(answer, task.expect).pass };
        }
        results.push(pair);
      }
    }
    const { summary, verdict } = summarizePairs(results, row.tasks);
    const previous = history.find(
      entry =>
        entry.repo === row.repo &&
        entry.skill === row.name &&
        entry.ranAt === row.ranAt
    );
    const regression =
      verdict === 'no-lift' || summary.with < previous?.summary?.with;
    await save({
      status: 'executed',
      skill: row.name,
      repo: row.repo,
      model,
      ranAt: now(),
      summary,
      verdict,
      results,
      job: regression ? 'repair' : null,
    });
  }
  return { status: 'executed', ...plan };
}
