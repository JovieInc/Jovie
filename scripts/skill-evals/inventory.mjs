#!/usr/bin/env node
// Exact skill/eval inventory reconciliation (JOV-16999).
//
//   node scripts/skill-evals/inventory.mjs [--json] [--strict-expiry]

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectCatalogVisibleSkills } from '../skill-catalog.mjs';
import { SKILL_EVAL_SCOPE_RE } from './inventory-contract.mjs';
import {
  CASES_DIR,
  changedPathsFromBase,
  loadPacks,
  loadWaivers,
  parseIsoDate,
  readCaseEntries,
  toIsoDay,
  WAIVERS_PATH,
  WAIVERS_SCHEMA,
} from './inventory-io.mjs';
import { auditWaiverEntries } from './inventory-waiver-audit.mjs';

export { SKILL_EVAL_SCOPE_RE } from './inventory-contract.mjs';
export {
  CASE_SCHEMA,
  CASES_DIR,
  changedPathsFromBase,
  loadPacks,
  loadWaivers,
  WAIVERS_PATH,
  WAIVERS_SCHEMA,
} from './inventory-io.mjs';

/**
 * @param {{
 *   root?: string,
 *   skills?: Array<{ name: string, paths?: string[] }>,
 *   cases?: Array<{ skill: string, file?: string, routing?: { should?: Array<{ prompt?: string, source?: string }>, shouldNot?: Array<{ prompt?: string, source?: string }> } }>,
 *   waivers?: { schema?: string, waivers?: Record<string, Record<string, unknown>> } | null,
 *   packs?: Array<{ name: string, localPaths?: string[] }>,
 *   now?: Date | string,
 *   changedPaths?: string[] | null,
 *   failOnStale?: boolean,
 * }} [options]
 */
export function reconcileSkillEvalInventory({
  root = process.cwd(),
  skills,
  cases,
  waivers,
  packs,
  now = new Date(),
  changedPaths = undefined,
  failOnStale = undefined,
} = {}) {
  const missingErrors = [];
  const errors = [];
  const warnings = [];
  const omittedSkills = [];

  const catalogSkills = skills ?? collectCatalogVisibleSkills({ root });
  const caseList = cases ?? readCaseEntries({ root });
  const packList = packs ?? loadPacks({ root });

  let waiverDoc = waivers;
  if (waivers === undefined) {
    const loaded = loadWaivers({ root });
    if (loaded.error) missingErrors.push(loaded.error);
    waiverDoc = loaded.data;
  } else if (waivers === null) {
    missingErrors.push(`measurement-missing: ${WAIVERS_PATH} not provided`);
  } else if (
    typeof waivers !== 'object' ||
    Array.isArray(waivers) ||
    waivers.schema !== WAIVERS_SCHEMA ||
    !waivers.waivers ||
    typeof waivers.waivers !== 'object' ||
    Array.isArray(waivers.waivers)
  ) {
    missingErrors.push(
      `measurement-missing: waivers must use schema ${WAIVERS_SCHEMA} with a "waivers" object`
    );
    waiverDoc = null;
  }

  if (!Array.isArray(catalogSkills) || catalogSkills.length === 0) {
    missingErrors.push('measurement-missing: skill catalog is empty');
  }
  if (!Array.isArray(caseList) || caseList.length === 0) {
    missingErrors.push(
      `measurement-missing: no skill eval case files found in ${CASES_DIR}`
    );
  }

  const catalogByName = new Map(
    (catalogSkills ?? []).map(skill => [skill.name, skill])
  );
  const packNames = new Set(packList.map(pack => pack.name));
  const todayIso = toIsoDay(now);
  const todayDate = parseIsoDate(todayIso);

  const caseBySkill = new Map();
  let promptCount = 0;
  const orphanCases = [];

  for (const entry of caseList ?? []) {
    const where =
      entry.file ?? `${CASES_DIR}/${entry.skill ?? '<unknown>'}.json`;
    if (!entry?.skill || typeof entry.skill !== 'string') {
      errors.push(`invalid-case: ${where} is missing a skill name`);
      continue;
    }
    if (!catalogByName.has(entry.skill)) {
      orphanCases.push(entry.skill);
      errors.push(
        `orphan-case: ${where} targets "${entry.skill}", which is not a catalog-visible skill`
      );
      continue;
    }
    if (caseBySkill.has(entry.skill)) {
      errors.push(
        `duplicate-case: multiple eval case files target "${entry.skill}"`
      );
      continue;
    }
    caseBySkill.set(entry.skill, entry);

    const should = Array.isArray(entry.routing?.should)
      ? entry.routing.should.filter(
          item =>
            typeof item?.prompt === 'string' && item.prompt.trim().length > 0
        )
      : [];
    const shouldNot = Array.isArray(entry.routing?.shouldNot)
      ? entry.routing.shouldNot.filter(
          item =>
            typeof item?.prompt === 'string' && item.prompt.trim().length > 0
        )
      : [];
    promptCount += should.length + shouldNot.length;
    if (should.length === 0 || shouldNot.length === 0) {
      errors.push(
        `empty-routing-case: ${where} (${entry.skill}) must define at least 1 should and 1 shouldNot routing prompt (found ${should.length} should, ${shouldNot.length} shouldNot)`
      );
    }
  }

  if ((caseList?.length ?? 0) > 0 && promptCount === 0) {
    missingErrors.push(
      `measurement-missing: zero routing prompts across ${caseList.length} eval case files`
    );
  }

  const waiverAudit = auditWaiverEntries({
    root,
    waiverEntries: waiverDoc?.waivers ?? {},
    catalogByName,
    caseBySkill,
    packList,
    packNames,
    todayIso,
    todayDate,
  });
  errors.push(...waiverAudit.errors);

  for (const skill of catalogSkills ?? []) {
    if (
      !caseBySkill.has(skill.name) &&
      !waiverAudit.waivedSkills.has(skill.name)
    ) {
      omittedSkills.push(skill.name);
      errors.push(
        `omitted-skill: "${skill.name}" has neither an eval case in ${CASES_DIR}/${skill.name}.json nor a reviewed waiver in ${WAIVERS_PATH}`
      );
    }
  }

  const touchedSkillScope =
    Array.isArray(changedPaths) &&
    changedPaths.some(path => SKILL_EVAL_SCOPE_RE.test(path));
  const enforceStale =
    typeof failOnStale === 'boolean'
      ? failOnStale
      : changedPaths === undefined || changedPaths === null
        ? true
        : touchedSkillScope;

  const staleMessages = waiverAudit.staleWaivers.map(
    item =>
      `stale-waiver: "${item.skill}" passed reviewBy ${item.reviewBy} (today ${todayIso}, ref ${item.ref}); renew review or add an eval case`
  );

  let scoreboardStatus = 'green';
  if (missingErrors.length > 0) {
    scoreboardStatus = 'missing';
  } else if (errors.length > 0) {
    scoreboardStatus = 'red';
  } else if (waiverAudit.staleWaivers.length > 0) {
    scoreboardStatus = 'stale';
  }

  const allErrors = [...missingErrors, ...errors];
  if (staleMessages.length > 0) {
    if (enforceStale) allErrors.push(...staleMessages);
    else warnings.push(...staleMessages);
  }

  return {
    ok: allErrors.length === 0,
    scoreboardStatus,
    summary: {
      catalogCount: catalogSkills?.length ?? 0,
      evaluatedCount: caseBySkill.size,
      waivedCount: waiverAudit.waivedSkills.size,
      omittedCount: omittedSkills.length,
      promptCount,
      staleWaiverCount: waiverAudit.staleWaivers.length,
    },
    omittedSkills,
    orphanCases,
    orphanWaivers: waiverAudit.orphanWaivers,
    overlaps: waiverAudit.overlaps,
    staleWaivers: waiverAudit.staleWaivers,
    missingErrors,
    errors: allErrors,
    warnings,
  };
}

/** @param {{ root?: string, now?: Date | string, changedPaths?: string[] | null, failOnStale?: boolean }} [options] */
export function validateSkillEvalInventory({
  root = process.cwd(),
  now = new Date(),
  changedPaths = null,
  failOnStale = undefined,
} = {}) {
  const effectiveFailOnStale =
    typeof failOnStale === 'boolean'
      ? failOnStale
      : Array.isArray(changedPaths)
        ? changedPaths.some(path => SKILL_EVAL_SCOPE_RE.test(path))
        : false;
  const report = reconcileSkillEvalInventory({
    root,
    now,
    changedPaths,
    failOnStale: effectiveFailOnStale,
  });
  return { errors: report.errors, warnings: report.warnings, report };
}

/** @param {ReturnType<typeof reconcileSkillEvalInventory>} report */
export function formatInventorySummary(report) {
  const { summary, scoreboardStatus } = report;
  return `inventory ${scoreboardStatus}: ${summary.evaluatedCount} evaluated + ${summary.waivedCount} waived = ${summary.evaluatedCount + summary.waivedCount}/${summary.catalogCount} skills (${summary.omittedCount} omitted, ${summary.staleWaiverCount} stale, ${summary.promptCount} prompts)`;
}

function main(argv) {
  const root = process.cwd();
  const strictExpiry = argv.includes('--strict-expiry');
  const changedPaths = strictExpiry
    ? undefined
    : changedPathsFromBase({ root });
  const failOnStale = strictExpiry
    ? true
    : changedPaths === null
      ? false
      : undefined;
  const report = reconcileSkillEvalInventory({
    root,
    changedPaths,
    failOnStale,
  });

  if (argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`[skill-evals] ${formatInventorySummary(report)}`);
    for (const warning of report.warnings) {
      console.warn(`  warn: ${warning}`);
      if (process.env.GITHUB_ACTIONS) {
        console.log(`::warning title=skill eval inventory::${warning}`);
      }
    }
    for (const error of report.errors) {
      console.error(`  fail: ${error}`);
    }
  }
  if (!report.ok) process.exit(1);
}

const invokedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : '';
if (import.meta.url === invokedPath) main(process.argv.slice(2));
