# Test duration budgets

Duration is separate from correctness, retry policy, and test timeout. Use
already-selected test executions; a timing check must not launch another test
job or change which tests run on a PR head or its combined merge-group head.

## Current evidence

- The web representative profiler targets 60 seconds total, 200 ms case p95,
  10 seconds setup, and 2 seconds for any case. It runs a fixed sample, not the
  full suite, and the hosted workflow is dispatch-only.
- For a **web Vitest unit** pilot, start shadowing **2,000 ms per test** and
  **5,000 ms per file**. Three hosted cohorts
  ([48410285172](https://github.com/JovieInc/Jovie/actions/runs/48410285172),
  [48503557050](https://github.com/JovieInc/Jovie/actions/runs/48503557050),
  [48513052579](https://github.com/JovieInc/Jovie/actions/runs/48513052579))
  each retained 14 web JUnit shards: about 174,868 passed case rows and 19,932
  file rows in total. Case p95 was 213-221 ms and p99 527-577 ms; file p95 was
  1.32-1.38 s and p99 4.35-4.60 s. Each run still had 71-81 cases over 2 s and
  54-59 files over 5 s, so seed exact exceptions rather than a blanket tier.
  JUnit and reporter case times are not runner wall clock; the Vitest file
  metric is the test phase, excluding transforms, worker startup and
  environment setup.
- Treat shell/Git contracts, database integrations and real browser flows as
  separate profiles. The three hosted script-contract monoliths had top file
  medians of 37.83, 29.79 and 28.28 seconds; do not apply the web unit budget
  to them. Package logs only expose selected slow cases, and the Playwright
  matrix reporter historically retained statuses and retry counts, not
  duration. Collect fresh comparable timings before setting those budgets.

## Collect and check

Append the custom reporter to the existing Vitest command without removing
its normal reporters. From the repository root, for example:

```sh
JOVIE_TEST_DURATION_PROFILE=scripts-local \
JOVIE_TEST_DURATION_REPORT=/tmp/test-duration.json \
pnpm exec vitest run --config scripts/vitest.config.mts \
  --reporter=default --reporter="$PWD/scripts/test-quality/vitest-duration-reporter.mjs" \
  lib/__tests__/stats.test.mjs

node scripts/test-quality/test-duration-ratchet.mjs \
  scripts-local candidate-policy.json trusted-base-policy.json /tmp/test-duration.json
```

Each policy is `{ "profile": "...", "caseMs": 2000, "fileMs": 5000,
"exceptions": {} }`. Those values illustrate the format, not a scripts-local
budget. Report and both policies must have the same profile. The host gives
the profile a stable runner/config/worker/retry meaning; don't replay a cache
hit as new evidence or pool source and combined runs by convenience.

The reporter keys cases by project, repo-relative file, full title and
same-title occurrence. It reports clean passing durations, counts skipped and
non-clean cases separately, and omits file timings if a case failed, repeated
or retried. The checker rejects incomplete, empty, duplicate or invalid
evidence and reports violations separately for cases and files.

After a comparable hosted cohort is measured, seed exact exceptions once,
with reviewed allowances for observed variation. On subsequent changes,
compare the candidate policy with the policy from the trusted base: a new
exception cannot replace an old one, and neither exception ceilings nor tier
budgets can increase. Do not lower a ceiling from one fast sample. Never infer
that an unselected test improved. The checker is not wired into PR Ready:
qualify it in shadow within existing source and combined-head commands before
making it blocking, and keep retry and test failure handling unchanged.
