# Homepage buyer pair

The first closed measurement on the revenue loop. Every homepage change that
lands on `main` is scored against the homepage it replaced, by the buyer-eval
personas, before a single real visitor is needed.

Pre-launch there is no traffic to A/B test against and no flags to split it
with, so the loop uses synthetic buyers. Real conversion data replaces the
judge as the metric once it exists; until then this is the closest signal to
"did this change make people more likely to sign up".

## How it runs

1. The `homepage-buyer-pair` workflow (GitHub registration disabled manually;
   source deleted 2026-12-09 by D5, see git history at
   `.github/workflows/homepage-buyer-pair.yml`) ran on a push to `main` that
   touches homepage source, or on dispatch. Restoring it means restoring that
   file and re-enabling the registration.
2. It builds the merged homepage with mock env (the same env CI's homepage
   visual compare uses), serves it on localhost, and
   `scripts/buyer-eval/homepage-capture.mjs` takes a desktop and a phone
   screenshot plus the visible text.
3. The champion is the last scored main homepage, kept in the Actions cache.
   `scripts/buyer-eval/homepage-pair.mjs` shows each persona both pages in
   one request and asks: would you click the main call to action and start
   signing up? A/B order alternates across samples so position bias cancels.
4. The rule in `decidePair` (`homepage-pair-policy.mjs`) turns the samples
   into a verdict, and the challenger becomes the new champion whatever the
   verdict.

The prediction is landing to `cta_click`, not payment. Golden Path still
proves the paid step in Stripe test mode.

## Verdicts

| Verdict | When |
| --- | --- |
| promote | mean p(start) up by at least 0.03 across ICP personas, and at least 3 of them lean to the challenger |
| reject | a blocker objection named by 2+ samples that the champion did not have, or the mirror of promote |
| hold | inside the noise floor, buyers split, too few coherent samples, the spend cap hit, or the off-ICP control persona wants it too |
| same | captures identical; nothing judged, nothing spent |
| judge-unsound | a dispatched A-A run (the homepage against itself) did not hold |

Every number lives in `PAIR_POLICY`, so changing the rule is a reviewed PR.

## Limits and safeguards

- No real traffic, no outbound. The page is served on localhost with mock
  auth and no database.
- One external call kind: the `dev.buyer-eval` Workers AI route (Cloudflare
  credits). Spend is capped at $0.25 a run and checked before every call; a
  run that hits the cap holds rather than deciding on partial data.
- Shadow mode: a verdict is a job summary and a receipt artifact, never a
  merge gate. A broken judge or a missing secret fails the job loudly.
- The page text is passed to the judge as quoted content with an instruction
  to ignore anything addressed to it. The page is our own source, so the
  injection risk is low, but the guard stays.

## Exit plan

Reviewed 2026-12-29, or after 20 scored homepage merges, whichever comes
first. If A-A dispatches hold and rejects matched what a person would have
flagged, a reject opens a revert PR for review. If A-A runs come out unsound,
or no run ever promoted or rejected, delete the workflow and both scripts.

## Seeding the champion

The first run on main has no champion and only records one. To score a
homepage change that landed before the loop existed, dispatch the workflow
on main with `seed_sha` set to the main commit just before that change. That
run builds and captures the older homepage as the champion and judges
nothing; the next run on main scores everything since it.

## Run it by hand

```bash
node --test scripts/buyer-eval/homepage-pair.test.mjs
WORKERS_AI_TOKEN=... node scripts/buyer-eval/homepage-pair.mjs \
  --base captures/champion --head captures/head --out receipt.json
```
