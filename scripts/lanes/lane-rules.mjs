/**
 * The lane and code sub-lane of a Linear issue, from lane-rules.json: the same rules
 * scripts/lanes/work_lane.py reads (`lane_of`, `code_sub_lane`), so the Urgent event admission and the
 * lane admission tick agree on where an issue belongs.
 */

import { readFileSync } from 'node:fs';

export const LANE_RULES = JSON.parse(
  readFileSync(new URL('./lane-rules.json', import.meta.url), 'utf8')
);
export const SUB_LANE_DEPTH = Object.freeze({ ...LANE_RULES.subLaneDepth });

const speedLabels = new Set(LANE_RULES.speedLabels);
const labelLanes = new Map([
  ...LANE_RULES.nonCodeLanes.map(lane => [`lane:${lane}`, lane]),
  ...Object.entries(LANE_RULES.extraLabelLanes),
]);
const nonCodeSet = new Set(LANE_RULES.nonCodeLanes);
/** Code sub-lane labels only; non-code `lane:design` etc. stay design-lane work. */
const subLaneLabels = new Set(
  LANE_RULES.subLanes
    .filter(sub => !nonCodeSet.has(sub))
    .map(sub => `lane:${sub}`)
);
const titleLanes = LANE_RULES.titleLanes.map(rule => ({
  pattern: new RegExp(rule.pattern, rule.ignoreCase ? 'i' : ''),
  lane: rule.lane,
}));

/** Lowercased label names of a Linear issue (`labels.nodes[].name`) or a mirror row (`labels: string[]`). */
export function issueLabels(issue) {
  const raw = Array.isArray(issue?.labels)
    ? issue.labels
    : (issue?.labels?.nodes ?? []).map(row => row?.name);
  return new Set(
    raw
      .filter(name => typeof name === 'string')
      .map(name => name.trim().toLowerCase())
  );
}

/** `code`, `speed` or the non-code lane, exactly as work_lane.lane_of decides it. */
export function laneOf(issue) {
  const labels = issueLabels(issue);
  if (
    labels.has('lane:code') ||
    [...labels].some(name => subLaneLabels.has(name))
  )
    return 'code';
  if ([...labels].some(name => speedLabels.has(name))) return 'speed';
  for (const label of [...labels].sort()) {
    if (labelLanes.has(label)) return labelLanes.get(label);
    for (const [prefix, lane] of LANE_RULES.labelPrefixLanes)
      if (label === prefix || label.startsWith(`${prefix}:`)) return lane;
  }
  const title = String(issue?.title ?? '');
  for (const { pattern, lane } of titleLanes)
    if (pattern.test(title)) return lane;
  return 'code';
}

/** The code sub-lane of an ordinary code issue, exactly as work_lane.code_sub_lane decides it. */
export function codeSubLane(issue) {
  const labels = issueLabels(issue);
  for (const sub of LANE_RULES.subLanes)
    if (labels.has(`lane:${sub}`)) return sub;
  const title = String(issue?.title ?? '').trimStart();
  for (const rule of LANE_RULES.subLaneRules) {
    if (
      rule.labels.some(name => labels.has(name)) ||
      [...labels].some(name =>
        rule.labelPrefixes.some(prefix => name.startsWith(prefix))
      ) ||
      rule.titlePrefixes.some(prefix => title.startsWith(prefix))
    )
      return rule.subLane;
  }
  return 'product';
}
