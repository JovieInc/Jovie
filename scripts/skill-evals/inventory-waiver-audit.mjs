import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PACKS_PATH, vendoredPack } from '../skill-lint.mjs';
import {
  MAX_WAIVER_DAYS,
  MIN_REASON_LENGTH,
  WAIVER_CATEGORIES,
} from './inventory-contract.mjs';
import { parseIsoDate, WAIVERS_PATH } from './inventory-io.mjs';

const LINEAR_REF_RE = /^[A-Z]{2,10}-[1-9]\d*$/;
const PLACEHOLDER_REASON_RE =
  /^(?:todo|tbd|n\/?a|none|exempt|waived|skip|placeholder|wip)\b/i;

/**
 * Validate waiver entries against catalog skills and eval cases.
 * @param {{
 *   root: string,
 *   waiverEntries: Record<string, Record<string, unknown>>,
 *   catalogByName: Map<string, { name: string, paths?: string[] }>,
 *   caseBySkill: Map<string, unknown>,
 *   packList: Array<{ name: string, localPaths?: string[] }>,
 *   packNames: Set<string>,
 *   todayIso: string,
 *   todayDate: Date | null,
 * }} ctx
 */
export function auditWaiverEntries(ctx) {
  const errors = [];
  const staleWaivers = [];
  const waivedSkills = new Set();
  const overlaps = [];
  const orphanWaivers = [];
  const {
    root,
    waiverEntries,
    catalogByName,
    caseBySkill,
    packList,
    packNames,
  } = ctx;

  for (const [skillName, entry] of Object.entries(waiverEntries)) {
    const skillRecord = catalogByName.get(skillName);
    if (!skillRecord) {
      orphanWaivers.push(skillName);
      errors.push(
        `orphan-waiver: ${WAIVERS_PATH} waives "${skillName}", which is not a catalog-visible skill`
      );
      continue;
    }
    if (caseBySkill.has(skillName)) {
      overlaps.push(skillName);
      errors.push(
        `overlap: "${skillName}" has both an eval case and a waiver in ${WAIVERS_PATH}; remove the waiver`
      );
      continue;
    }
    waivedSkills.add(skillName);

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`invalid-waiver: "${skillName}" entry must be an object`);
      continue;
    }
    const category = entry.category;
    if (typeof category !== 'string' || !WAIVER_CATEGORIES.has(category)) {
      errors.push(
        `invalid-waiver: "${skillName}" category must be one of ${[...WAIVER_CATEGORIES].join(', ')}`
      );
    }
    const reason = typeof entry.reason === 'string' ? entry.reason.trim() : '';
    if (
      reason.length < MIN_REASON_LENGTH ||
      PLACEHOLDER_REASON_RE.test(reason)
    ) {
      errors.push(
        `invalid-waiver: "${skillName}" needs a concrete reason (>= ${MIN_REASON_LENGTH} chars, no placeholders)`
      );
    }
    if (typeof entry.reviewedBy !== 'string' || !entry.reviewedBy.trim()) {
      errors.push(`invalid-waiver: "${skillName}" requires reviewedBy`);
    }
    const ref = entry.ref;
    if (typeof ref !== 'string' || !LINEAR_REF_RE.test(ref.trim())) {
      errors.push(
        `invalid-waiver: "${skillName}" requires a Linear issue ref (e.g. JOV-16999)`
      );
    }

    const reviewedAtDate = parseIsoDate(entry.reviewedAt);
    const reviewByDate = parseIsoDate(entry.reviewBy);
    if (!reviewedAtDate) {
      errors.push(
        `invalid-waiver: "${skillName}" reviewedAt must be a valid YYYY-MM-DD date`
      );
    }
    if (!reviewByDate) {
      errors.push(
        `invalid-waiver: "${skillName}" reviewBy must be a valid YYYY-MM-DD date`
      );
    }
    if (reviewedAtDate && reviewByDate) {
      const spanDays =
        (reviewByDate.getTime() - reviewedAtDate.getTime()) / 86_400_000;
      if (spanDays < 0) {
        errors.push(
          `invalid-waiver: "${skillName}" reviewBy (${entry.reviewBy}) cannot precede reviewedAt (${entry.reviewedAt})`
        );
      } else if (spanDays > MAX_WAIVER_DAYS) {
        errors.push(
          `invalid-waiver: "${skillName}" waiver window (${Math.round(spanDays)}d) exceeds ${MAX_WAIVER_DAYS}d max`
        );
      }
      if (ctx.todayDate && reviewByDate.getTime() < ctx.todayDate.getTime()) {
        staleWaivers.push({
          skill: skillName,
          reviewBy: entry.reviewBy,
          reviewedBy: entry.reviewedBy,
          ref,
        });
      }
    }

    if (category === 'vendored-upstream') {
      const pack = entry.pack;
      if (typeof pack !== 'string' || !packNames.has(pack)) {
        errors.push(
          `invalid-waiver: "${skillName}" vendored-upstream waiver must name a tracked pack in ${PACKS_PATH}`
        );
      } else if (
        !Array.isArray(skillRecord.paths) ||
        skillRecord.paths.length === 0
      ) {
        errors.push(
          `invalid-waiver: "${skillName}" vendored-upstream waiver requires skill paths to verify byte-identity against pack "${pack}"`
        );
      } else {
        const primaryPath = resolve(root, skillRecord.paths[0]);
        if (!existsSync(primaryPath)) {
          errors.push(
            `invalid-waiver: "${skillName}" primary file ${skillRecord.paths[0]} not found`
          );
        } else {
          const text = readFileSync(primaryPath, 'utf8');
          const actualPack = vendoredPack(
            root,
            skillRecord.paths,
            text,
            packList
          );
          if (actualPack !== pack) {
            errors.push(
              `invalid-waiver: "${skillName}" claims vendored-upstream pack "${pack}" but is ${actualPack ? `byte-identical to "${actualPack}"` : 'a Jovie-authored or Jovie-overridden skill (add an eval case instead)'}`
            );
          }
        }
      }
    }

    if (category === 'alias-or-wrapper') {
      const coveredBy = entry.coveredBy;
      if (
        typeof coveredBy !== 'string' ||
        !coveredBy.trim() ||
        coveredBy === skillName ||
        !caseBySkill.has(coveredBy)
      ) {
        errors.push(
          `invalid-waiver: "${skillName}" alias-or-wrapper waiver must set coveredBy to a distinct eval-covered catalog skill`
        );
      }
    }
  }

  return { errors, staleWaivers, waivedSkills, overlaps, orphanWaivers };
}
