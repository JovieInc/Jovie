#!/usr/bin/env node
// Consumer pin drift gate (JOV-INV-049): warn on behind pins, dispatch bump, fail only on stale red bump PRs.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '../..');

async function loadBumpHealth() {
  const pinned = join(REPO_ROOT, '.company-ci/guards/pin-bump-health.mjs');
  const local = join(__dirname, 'pin-bump-health.mjs');
  const target = existsSync(pinned) ? pinned : local;
  return import(pathToFileURL(target).href);
}

async function loadBumpDispatch() {
  const pinned = join(REPO_ROOT, '.company-ci/guards/pin-bump-health.mjs');
  const local = join(__dirname, 'pin-bump-health.mjs');
  const target = existsSync(pinned) ? pinned : local;
  const mod = await import(pathToFileURL(target).href);
  return mod.requestPinBumpDispatch;
}

async function main() {
  const driftStatus = Number(process.env.DRIFT_STATUS);
  if (!Number.isFinite(driftStatus)) {
    console.error('pin-drift-gate: DRIFT_STATUS missing');
    process.exitCode = 2;
    return;
  }
  if (driftStatus === 2) {
    console.error('pin-drift-gate: pin drift evidence unavailable');
    process.exitCode = 2;
    return;
  }

  const warn = driftStatus === 3 || driftStatus === 1;
  if (warn) {
    console.warn(
      '::warning title=Pin drift::Consumer pin is behind JovieInc/ci canon/guards; compounding/ci-pin-* bump bot should land the pin (refs JOV-13093).'
    );
    const requestPinBumpDispatch = await loadBumpDispatch();
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
    const dispatch = await requestPinBumpDispatch({
      consumerRepo: process.env.GITHUB_REPOSITORY,
      pinned: process.env.CI_PIN,
      token,
    });
    if (dispatch.dispatched) {
      console.log('pin-drift-gate: requested ci pin bump dispatch');
    } else if (token) {
      console.warn(
        `::warning::pin-drift-gate: bump dispatch skipped — ${dispatch.reason}`
      );
    }
  }

  const { evaluateBumpPrHealth } = await loadBumpHealth();
  const health = await evaluateBumpPrHealth(process.env.GITHUB_REPOSITORY, {
    token: process.env.GITHUB_TOKEN,
  });
  if (!health.ok) {
    console.error(`pin-drift-gate: ${health.reason}`);
    process.exitCode = 1;
    return;
  }
  console.log('pin-drift-gate: ok');
}

main().catch(e => {
  console.error(`pin-drift-gate: ${e.message}`);
  process.exitCode = 2;
});
