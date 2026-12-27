## Review guidelines

Report only P0 or P1 bugs that would block a release, each with a repro on input
the app accepts (route, payload or state), expected versus actual, and file and
line. Skip style, refactors, nits and paths that validation already rejects.
Full bar: [docs/REVIEW_BAR.md](../../docs/REVIEW_BAR.md).

## Analytics counter writes

Each metric has exactly one named writer. See the
[writer registry](../../docs/analytics/METRIC_WRITERS.md). Analytics PRs cite the
registry and update it when changing counter ownership.
