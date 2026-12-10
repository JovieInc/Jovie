#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const repository = 'Jovie';
const budgets = [
  { platform: 'Linux', sku: 'actions_linux', ideal: 296987, budget: 386083 },
  { platform: 'macOS', sku: 'actions_macos', ideal: 5300, budget: 6890 },
];

function report(month, usage) {
  if (
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '') ||
    !Array.isArray(usage?.usageItems)
  ) {
    throw new Error(
      'Expected a YYYY-MM month and a GitHub billing report with usageItems.'
    );
  }

  const totals = new Map(budgets.map(({ sku }) => [sku, 0]));
  for (const row of usage.usageItems) {
    if (
      row.repositoryName?.toLowerCase().replace(/^jovieinc\//, '') !==
        repository.toLowerCase() ||
      row.product?.toLowerCase() !== 'actions'
    ) {
      continue;
    }
    const sku = row.sku?.toLowerCase().replaceAll(' ', '_');
    if (!totals.has(sku)) continue;

    if (
      row.date?.slice(0, 7) !== month ||
      row.unitType?.toLowerCase() !== 'minutes' ||
      !Number.isSafeInteger(row.quantity) ||
      row.quantity < 0
    ) {
      throw new Error(`Invalid ${repository} ${sku} billing row for ${month}.`);
    }
    totals.set(sku, totals.get(sku) + row.quantity);
  }

  if (![...totals.values()].some(minutes => minutes > 0)) {
    throw new Error(
      `No standard hosted runner minutes found for ${repository} in ${month}.`
    );
  }

  const lines = [
    `## ${repository} CI minutes budget for ${month}`,
    '',
    '| Runner | Measured minutes | Ideal minutes | Budget minutes | Result |',
    '| --- | ---: | ---: | ---: | --- |',
  ];
  let breached = false;
  for (const { platform, sku, ideal, budget } of budgets) {
    const actual = totals.get(sku);
    const excess = actual - budget;
    breached ||= excess > 0;
    const result = excess > 0 ? `Breach (+${excess})` : 'Within budget';
    lines.push(
      `| ${platform} | ${actual} | ${ideal} | ${budget} | ${result} |`
    );
  }
  if (breached) lines.push('', 'Post this report as a comment on JOV-17164.');
  return lines.join('\n');
}

try {
  const [month, file, ...extra] = process.argv.slice(2);
  if (!file || extra.length) {
    throw new Error(
      'Usage: node scripts/ci-minutes-budget.mjs YYYY-MM <billing-report.json>'
    );
  }
  console.log(
    report(month, JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8')))
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
