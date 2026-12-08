# GitHub Actions runway report

Run `node scripts/actions-runway/report.mjs < observation.json` to model
one standard GitHub-hosted runner class. The JSON report gives actual minutes,
per-job rounded minutes, rounding overhead, and a daily projection. Set
`scale` to rerun the same window at a different job volume with the same mix
and durations.

Supply `observation.source` as a receipt or URL that identifies both the
repo and runner class, `observation.start` and `observation.end` as ISO 8601
timestamps, and `observation.jobs` as GitHub Actions job records with
`id`, `started_at`, and `completed_at`. Include each executed attempt
whose completion falls in `(start, end]`, including retries and failed jobs.
Use a window with complete coverage for the declared scope. Exclude jobs that
never ran, self-hosted jobs, and jobs from other runner classes. When a job
starts before the window and completes inside it, attribute its full duration
to completion. A single-run sample can exercise the report, but a representative
window is needed to estimate a steady daily rate.

Optional inputs:

- `price` requires `source` and `usdPerMinute` for the selected class. This
  computes a gross list-price scenario before any entitlement, including the
  free standard-runner usage on public repositories.
- `allowance` requires `source`, `remainingMinutes` as of the observation end,
  and `resetsAt`. Supply remaining minutes already expressed in the selected
  runner class's units and allocated to this scope. The report projects when
  those minutes run out before the next reset. Whether jobs stop or paid
  overages begin depends on the account's billing policy.

The report leaves absent pricing and allowance results null. Its decision is
advisory until an automated collector and a backtest against independent
observations are available. Company cash runway requires separate Mercury
balance and outflow data and Stripe revenue data.
