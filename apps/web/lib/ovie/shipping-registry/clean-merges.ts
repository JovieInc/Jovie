/**
 * Verified-clean rollups from jovie-clean-merges/v1.
 * The report is not on main yet. A missing report stays unknown.
 * knownNotClean stays hidden until its repair links are rechecked.
 * A null cleanRate is unknown. The Dec 23-27 sample stays unknown until Tim says it is complete.
 */

import {
  CLEAN_MERGES_REPORT_URL,
  coverageText,
  measuredCleanCount,
  repairFields,
  unknownCleanField,
  verdictFields,
} from './clean-merges-audit';
import { countText, finite, record, text } from './fields';

export { CLEAN_MERGES_REPORT_URL, markedCountText } from './clean-merges-audit';

export const CLEAN_MERGES_NOT_LANDED = 'not landed yet';

export const KNOWN_REPAIR_HOLD =
  'knownNotClean stays hidden until its repair links are rechecked';

/** Flip only after Tim says the random 20 of 552 Dec 23-27 merges are complete. */
export const VERIFIED_CLEAN_SAMPLE_COMPLETE = false;

export const VERIFIED_CLEAN_SAMPLE_REASON =
  "Merges aren't reviewed after landing; sample in progress (20 of 552 merges from Dec 23-27). No partial rate until the sample is complete.";

const CLEAN_RATE_REASONS = new Set([
  'no-post-merge-reviews',
  'review-coverage-too-low',
  'no-matured-merges',
]);

const COUNT_KEYS = [
  'merges',
  'pending',
  'matured',
  'reviewed',
  'clean',
  'possibleNotClean',
  'unreviewed',
  'withoutPostMergeReview',
  'commentsUnavailable',
  'unverified',
  'mergesPerHour',
] as const;

function rateReason(value: unknown): string {
  const reason = text(value);
  if (reason && CLEAN_RATE_REASONS.has(reason)) return reason;
  return 'cleanRate is empty';
}

function rateHold(cleanRate: number | null, reason: unknown): string {
  if (cleanRate === null) return rateReason(reason);
  if (VERIFIED_CLEAN_SAMPLE_COMPLETE) {
    return 'Sample is complete only with size, dates, and a 95% interval';
  }
  return VERIFIED_CLEAN_SAMPLE_REASON;
}

function rollupFields(
  key: 'h24' | 'd7',
  rollup: unknown,
  sourceAt: string | null,
  nowMs: number
) {
  const window = key === 'h24' ? 'trailing 24 hours' : 'trailing 7 days';
  const body = record(rollup);
  if (!body) {
    return [
      unknownCleanField(
        `clean-rate-${key}`,
        `Clean rate, ${window}`,
        'cleanRate is empty',
        sourceAt,
        window,
        nowMs
      ),
      unknownCleanField(
        `clean-${key}-reviewCoverage`,
        `reviewCoverage, ${window}`,
        'reviewCoverage was not published',
        sourceAt,
        window,
        nowMs
      ),
    ];
  }

  const cleanRate = finite(body.cleanRate);
  const hold = rateHold(cleanRate, body.cleanRateReason);
  const counts = COUNT_KEYS.map(name =>
    measuredCleanCount(
      `clean-${key}-${name}`,
      `${name}, ${window}`,
      countText(body[name]),
      `${CLEAN_MERGES_REPORT_URL}#${key}.${name}`,
      sourceAt,
      window,
      `${name} was not published`,
      nowMs
    )
  );
  const hourlyRate = finite(body.cleanMergesPerHour);

  return [
    unknownCleanField(
      `clean-rate-${key}`,
      `Clean rate, ${window}`,
      hold,
      sourceAt,
      'sample, not a live rate',
      nowMs
    ),
    measuredCleanCount(
      `clean-${key}-reviewCoverage`,
      `reviewCoverage, ${window}`,
      coverageText(body.reviewCoverage),
      `${CLEAN_MERGES_REPORT_URL}#${key}.reviewCoverage`,
      sourceAt,
      window,
      'reviewCoverage was not published',
      nowMs
    ),
    unknownCleanField(
      `clean-merges-per-hour-${key}`,
      `Clean merges/h, ${window}`,
      hourlyRate === null && cleanRate === null
        ? rateReason(body.cleanRateReason)
        : hold,
      sourceAt,
      'not a live rate',
      nowMs
    ),
    unknownCleanField(
      `clean-rate-among-matured-${key}`,
      `cleanRateAmongMatured, ${window}`,
      finite(body.cleanRateAmongMatured) === null
        ? rateReason(body.cleanRateReason)
        : hold,
      sourceAt,
      'not a live rate',
      nowMs
    ),
    unknownCleanField(
      `clean-${key}-known-repairs`,
      `Known repairs, ${window}`,
      KNOWN_REPAIR_HOLD,
      sourceAt,
      'not the clean rate',
      nowMs
    ),
    ...counts,
  ];
}

function missingPair(reason: string, nowMs: number, window: string) {
  return [
    unknownCleanField(
      'clean-rate-h24',
      'Clean rate, trailing 24 hours',
      reason,
      null,
      window,
      nowMs
    ),
    unknownCleanField(
      'clean-h24-reviewCoverage',
      'reviewCoverage, trailing 24 hours',
      reason,
      null,
      window,
      nowMs
    ),
    unknownCleanField(
      'clean-rate-d7',
      'Clean rate, trailing 7 days',
      reason,
      null,
      window,
      nowMs
    ),
    unknownCleanField(
      'clean-d7-reviewCoverage',
      'reviewCoverage, trailing 7 days',
      reason,
      null,
      window,
      nowMs
    ),
  ];
}

export function projectCleanMerges(input: {
  readonly report: unknown;
  readonly landed: boolean;
  readonly readFailed?: boolean;
  readonly nowMs: number;
}) {
  if (input.readFailed) {
    return {
      sourceAt: null,
      fields: missingPair(
        'clean-merge report could not be read',
        input.nowMs,
        'not a live rate'
      ),
    };
  }

  if (!input.landed) {
    return {
      sourceAt: null,
      fields: missingPair(
        CLEAN_MERGES_NOT_LANDED,
        input.nowMs,
        VERIFIED_CLEAN_SAMPLE_REASON
      ),
    };
  }

  const report = record(input.report);
  const sourceAt = text(report?.generatedAt);
  if (!report || report.schema !== 'jovie-clean-merges/v1') {
    return {
      sourceAt,
      fields: missingPair(
        'clean-merge report schema is not jovie-clean-merges/v1',
        input.nowMs,
        'not a live rate'
      ),
    };
  }

  const windows = record(report.windowHours);
  const policy = record(report.cleanRatePolicy);
  const root = (
    id: string,
    label: string,
    value: string | null,
    hash: string,
    missing: string
  ) =>
    measuredCleanCount(
      id,
      label,
      value,
      `${CLEAN_MERGES_REPORT_URL}#${hash}`,
      sourceAt,
      'report window',
      missing,
      input.nowMs
    );

  return {
    sourceAt,
    fields: [
      root(
        'clean-window-hours-h24',
        'windowHours h24',
        countText(windows?.h24),
        'windowHours.h24',
        'windowHours was not published'
      ),
      root(
        'clean-window-hours-d7',
        'windowHours d7',
        countText(windows?.d7),
        'windowHours.d7',
        'windowHours was not published'
      ),
      root(
        'clean-fix-forward-window-hours',
        'fixForwardWindowHours',
        countText(report.fixForwardWindowHours),
        'fixForwardWindowHours',
        'fixForwardWindowHours was not published'
      ),
      measuredCleanCount(
        'clean-rate-policy-coverage',
        'cleanRatePolicy minReviewCoverageForCleanRate',
        coverageText(policy?.minReviewCoverageForCleanRate),
        `${CLEAN_MERGES_REPORT_URL}#cleanRatePolicy`,
        sourceAt,
        'clean rate policy',
        'cleanRatePolicy was not published',
        input.nowMs
      ),
      measuredCleanCount(
        'clean-rate-policy-reviewed',
        'cleanRatePolicy minReviewedForCleanRate',
        countText(policy?.minReviewedForCleanRate),
        `${CLEAN_MERGES_REPORT_URL}#cleanRatePolicy`,
        sourceAt,
        'clean rate policy',
        'cleanRatePolicy was not published',
        input.nowMs
      ),
      ...rollupFields('h24', report.h24, sourceAt, input.nowMs),
      ...rollupFields('d7', report.d7, sourceAt, input.nowMs),
      ...repairFields(report, sourceAt, input.nowMs),
      ...verdictFields(report.verdicts, sourceAt, input.nowMs),
    ],
  };
}
