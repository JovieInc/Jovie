# One captain per initiative

A Linear initiative with a testable outcome gets one Capy captain. The captain
works until the outcome is met, then closes its initiative and archives itself.
`initiative-gate.mts` decides when one starts and when it's finished. No server,
no database: the state is Linear, Capy and git.

## What an initiative must say

Its content has these six sections, and it has a target date. `admit` refuses
anything else and says what's missing.

- `## Outcome`: what is true for whom once this is done.
- `## Check`: one command in backticks. Exit 0 is met, 1 is not met, anything
  else is broken. Someone other than the captain writes it.
- `## Baseline`: what the Check prints today. It must fail before the start.
- `## Target`: the number that counts as done.
- `## Owns`: the paths this captain may change, in backticks. List shared ones
  too, such as the lockfile, the database schema or shared UI. Two captains
  never hold the same path, and a path is free again when its captain ends.
- `## Never`: what it may not do to get there.

## The steps

| Step | Who | Ends when |
| --- | --- | --- |
| Write the six sections and the Check | person or model | the Check runs and fails |
| Admit | `admit` | start, wait or refuse, with reasons |
| Start the captain | kick-off issue delegated to Capy | captain thread exists |
| Pick models, split work, ship PRs | captain | the Check passes on main |
| Prove it | a model from another family runs `prove` on main | 2 passes, 60 min apart |
| Decide | `review`, inside every `prove` | continue, nudge, close or return |
| Close | captain | initiative Completed, thread archived |

Each run of the Check records the git blob id of the file that ran. Only runs
of the version that was red before the start count, so editing the Check can't
close anything: `review` ends that run at once with `return`.

`prove` runs the Check, records the proof and prints the verdict together. The
captain acts on that verdict in the same turn. In tier 1 the second pass sat for
19 hours because nobody asked for a verdict.

`return` means the captain stops, writes what it learned on the initiative, and
the initiative goes back to Planned. A captain can't create an initiative, and
the captain's own word never closes one.

## Tiers

Limits live in `initiative-gate.json`. One wrong close, or any charge, drops a
tier.

| Tier | Runs | Cap | Moves up when |
| --- | --- | --- | --- |
| 0 | the gate's tests | none started | all pass |
| 1 | one initiative | 1, for 24 h | it closes on two outside passes, or returns honestly, at $0 |
| 2 | three initiatives | 2 at once, 72 h each | all three end honestly, no wrong close, at most 1 nudge, $0 |
| 3 | every new initiative that passes `admit` | 3 at once, 5 starts a day | Tim says yes to the tier 2 results |

Existing captains and existing initiatives are outside all of this.
