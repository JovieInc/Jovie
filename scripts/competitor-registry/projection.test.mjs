import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aiFactor,
  calibrateDials,
  fixedMonthly,
  median,
  monthlyGrowth,
  project,
  projectBoth,
  scaleFactor,
} from './projection.mjs';

const dials = { llmAnnualDecline: 0.9, scaleLearningRate: 0.25 };
const base = {
  revenueAnnual: 1_200_000,
  growthAnnual: 0,
  storeShare: 0.3,
  marketingShare: 0.5,
  contentShare: 0.1,
  aiShare: 0.5,
  margin: -0.1,
};
// Content-heavy business that loses money at any scale on the flat curve.
const contentHeavy = {
  ...base,
  marketingShare: 0.4,
  contentShare: 0.3,
  margin: -0.05,
};

test('monthly growth compounds to the annual rate', () => {
  assert.ok(Math.abs(Math.pow(1 + monthlyGrowth(0.7), 12) - 1.7) < 1e-9);
});

test('fixed cost is the residual that reconciles the observed margin', () => {
  const { fixed, inconsistent } = fixedMonthly(base);
  assert.ok(Math.abs(fixed - 20_000) < 1e-6); // 20% of 100k/month
  assert.equal(inconsistent, false);
  assert.equal(fixedMonthly({ ...base, margin: 0.2 }).inconsistent, true);
});

test('month 0 reproduces the observed margin on both curves', () => {
  const both = projectBoth(base, dials, { months: 12 });
  assert.ok(Math.abs(both.flat.margin0 - -0.1) < 1e-9);
  assert.ok(Math.abs(both.declining.margin0 - -0.1) < 1e-9);
});

test('flat curve with no growth never crosses when losing money', () => {
  const r = project(contentHeavy, dials, { months: 24, curve: 'flat' });
  assert.equal(r.crossoverMonth, null);
  assert.equal(r.verdict, 'not within horizon');
});

test('declining content cost can cross a flat business into profit', () => {
  const r = project(contentHeavy, dials, { months: 36, curve: 'declining' });
  assert.notEqual(r.crossoverMonth, null);
  assert.ok(r.marginEnd > r.margin0);
});

test('growth amortizes fixed cost on the flat curve', () => {
  const r = project({ ...base, growthAnnual: 1 }, dials, {
    months: 36,
    curve: 'flat',
  });
  assert.notEqual(r.crossoverMonth, null);
  assert.ok(r.cashNeeded > 0);
});

test('cash decides default alive vs default dead', () => {
  const grower = { ...base, growthAnnual: 1 };
  const need = project(grower, dials, { curve: 'flat' }).cashNeeded;
  assert.equal(
    project({ ...grower, cash: need + 1 }, dials, { curve: 'flat' }).verdict,
    'default alive'
  );
  assert.equal(
    project({ ...grower, cash: need / 2 }, dials, { curve: 'flat' }).verdict,
    'default dead'
  );
});

test('AI factor floors at the non-AI share', () => {
  assert.equal(aiFactor(0, 0.6, 0.9), 1);
  assert.ok(Math.abs(aiFactor(12, 0.6, 0.9) - 0.46) < 1e-9);
  assert.ok(aiFactor(600, 0.6, 0.9) >= 0.4 - 1e-12);
});

test('scale factor halves cost per doubling at a 50% learning rate', () => {
  assert.equal(scaleFactor(1, 0.5), 1);
  assert.ok(Math.abs(scaleFactor(2, 0.5) - 0.5) < 1e-9);
  assert.equal(scaleFactor(4, 0), 1);
});

test('dials are medians of logged observations, scale clamped', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([]), null);
  const d = calibrateDials([
    { dial: 'llm', value: 0.9 },
    { dial: 'llm', value: 0.889 },
    { dial: 'llm', value: 0.975 },
    { dial: 'scale', value: 0.5 },
    { dial: 'scale', value: -0.15 },
  ]);
  assert.equal(d.llmAnnualDecline, 0.9);
  assert.equal(d.scaleLearningRate, 0.25);
});

test('projection is deterministic', () => {
  assert.deepEqual(project(base, dials), project(base, dials));
});
