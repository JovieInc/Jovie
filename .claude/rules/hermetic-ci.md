---
paths: ["**/*.test.*", "**/*.spec.*", "**/tests/**", "**/test_*.py", "**/vitest.config.*", "**/playwright.config.*", ".github/workflows/**", ".github/actions/**", ".github/scripts/**"]
---

# Hermetic CI contract
Use apps/web/tests/emulate/kit.ts for per-test loopback services and always close them in teardown. Keep live certification and canaries on real providers.

A CI verdict depends on the commit and nothing else: not the date, not another host's uptime, not what the runner image shipped this week, not test order. Each invariant below has a gate that fails the PR. This is a contract, not a convention.

| # | Invariant | Rule id | Gate |
|---|---|---|---|
| 1 | No real wall clock in tests: no test compares the real clock to a fixed date | `wall-clock` | `scripts/wall-clock-test-guard.mjs` |
| 2 | No live network: tests replace the transport or use a loopback server they start | `network` | `scripts/hermetic-ci-guard.mjs` |
| 3 | No unpinned tools or deps: actions by 40-char SHA, tools at an exact version with a checksum, lockfile installs | `unpinned`, `runner-image` | `scripts/hermetic-ci-guard.mjs` |
| 4 | No shared mutable state between tests: own temp dir per test, per-file isolation on | `shared-state` | `scripts/hermetic-ci-guard.mjs` |
| 5 | Deterministic seeds: randomness is seeded or replaced | `seeds` | `scripts/hermetic-ci-guard.mjs` |
| 6 | No reliance on runner-installed tools: a job provisions every toolchain it runs | `runner-tools` | `scripts/hermetic-ci-guard.mjs` |
| 6a | No output that differs by coreutils build: sub-second timestamps come from the toolchain (`node -p 'Date.now()'`), never `date +%3N` | `image-shell` | `scripts/hermetic-ci-guard.mjs` |
| 7 | No dependency skew: a workflow_run job takes actions and scripts from trusted main, and a sparse checkout is the generated import closure of what its job runs | `head-checkout`, `generated`, `hand-written` | `scripts/workflow-dependency-skew-guard.mjs` |

All three gates run in the `external-api-guard` fast lane (`scripts/ci-fast-lanes.mjs`), which Source Validation runs on every PR and merge group, and in `pnpm preflight:changed`.

## Ratchets

Existing debt is frozen per file in `scripts/lib/wall-clock-test-guard.ratchet.json` and `scripts/lib/hermetic-ci-guard.ratchet.json`. A count may only go down.

- New file with a violation, or a baselined file whose count grows: the PR fails. Fix the code.
- After removing violations: `node scripts/hermetic-ci-guard.mjs --write` (or the wall-clock guard's `--write`) lowers the ceiling. `--write` never raises it.
- Never hand-edit a ratchet upward, never add a skip list, never move a test out of a scanned path to dodge the gate. A false positive is a bug in the guard: fix the guard with a test in the same PR.

Hand-written sparse-checkout lists are frozen per workflow in `scripts/lib/sparse-checkout-handwritten.ratchet.json`. To pay one down, put `# sparse-closure: <non-code roots>` on the line above `sparse-checkout:` and run `node scripts/workflow-dependency-skew-guard.mjs --write`. Roots are only files no import reaches: version files and JSON read at runtime. The job's `uses: ./` actions, executed scripts and their imports are added for you, and `--write` lowers the ratchet.

## How to comply

- Clock: `vi.useFakeTimers()` + `vi.setSystemTime(...)`, or pass `now` into the code under test. Calendar deadlines that must expire use `apps/web/tests/utils/calendar-deadline-clock.ts`; only the daily time-bomb scan reads the real date.
- Network: `vi.stubGlobal('fetch', ...)`, `vi.mock`, msw, Playwright `page.route`, `unittest.mock.patch`. Loopback (`127.0.0.1`, `localhost`) and reserved names (`example.com`, `*.test`, `*.invalid`) pass.
- Tools: download by pinned version, verify sha256, call by absolute path (see `.github/scripts/run-actionlint.sh`). No `@latest`, no `curl | sh`, no `apt-get install` in a gate, no `*-latest` runner image.
- State: `mkdtemp` / `tmp_path`, never a literal `/tmp/...`. No `--test-isolation=none`, `isolate: false`, or shuffle.
- Seeds: `vi.spyOn(Math, 'random')`, a seeded generator passed in, `random.Random(1234)`. A quoted example is not a draw; a template or f-string interpolation still is.
- Toolchains: `./.github/actions/setup-node-pnpm`, `actions/setup-python`, `actions/setup-go` in the same job that runs them.
- Dependency skew: a workflow_run job checks out `main` for the actions and scripts it runs, and PR content goes to its own `path:`. A job that must run the exact head it analyzes says why with `# head-checkout-exception: <reason>` on that checkout.

## Fixtures that run git

A test fixture that creates commits sets its own identity and signing config. A GitHub-hosted runner has no `user.name`/`user.email`, so a bare `git commit` there fails with `Author identity unknown / fatal: empty ident name` while passing on every machine where a developer configured git — the verdict depends on the host, which is the thing this contract forbids.

```js
const git = (...args) =>
  execFileSync('git', args, {
    cwd: repo,
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: join(repo, '.gitconfig'),
      GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
```

`GIT_CONFIG_GLOBAL` at a scratch file and `GIT_CONFIG_SYSTEM=/dev/null` also keep the host's `commit.gpgsign` out of the fixture. A per-call `-c user.name=…` covers only the call that carries it; prefer repo `git config` or the env above so every commit the fixture makes is covered. Verify by running the suite with `HOME=/nonexistent` and the identity variables unset.

## Limits the gates do not cover

Static checks: a live call built from a variable URL, or state shared through a database row, is not seen. Go modules and language toolchains are still fetched from their registries by the pinned setup actions.

The git-identity rule above is a convention, not a gate. Whether a fixture covers every commit it makes depends on wrappers and helper modules, and a static rule cannot tell a fixture that injects `-c user.name` inside its own `git` wrapper from one that passes it at a single call site — the first is correct, the second is the bug. Two scans of the current tree bear that out: a file-level text check finds nothing, and an AST check with wrapper and import awareness flags 23 files that all do set an identity correctly. Until a rule can separate those, the check that catches this class is running the suite without a host identity (`HOME=/nonexistent`, `GIT_AUTHOR_*`/`GIT_COMMITTER_*` unset), which is what CI already does and what a local run does not.
