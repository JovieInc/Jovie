# Monthly CI minutes budget

At the start of each month, use the JovieInc GitHub billing export to compare
the previous complete calendar month's Jovie Linux and macOS minutes against
the budget in [JOV-17164](https://linear.app/jovie/issue/JOV-17164). Use the
billing `quantity` in minutes, including usage with a net charge of zero.

Run this with existing permission to read organization billing. Keep the raw
organization export local.

```sh
gh api '/organizations/JovieInc/settings/billing/usage?year=2026&month=11' > billing-report.json &&
  node scripts/ci-minutes-budget.mjs 2026-11 billing-report.json
```

Replace both dates with the same completed month. The comparison includes
Jovie's standard GitHub-hosted Actions Linux and macOS SKUs. The original
30-day baseline ended Dec 8, 2026. Its 2,249,566 Linux minutes were measured,
and the 296,987-minute ideal was estimated. The monthly Linux budget is
386,083 minutes and the macOS budget is 6,890 minutes.

If either row exceeds its budget, paste the Markdown report into a comment on
[JOV-17164](https://linear.app/jovie/issue/JOV-17164). Use the same issue for
every breach.

Ship now with a monthly operator-run comparison. Re-evaluate after the first
full calendar-month export has been verified. Then schedule it from a runner
with existing org billing access and route breach reports to the same issue.
