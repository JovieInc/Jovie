# Codex setup for Jovie

Read `canon/OPERATING_SYSTEM.md` and `AGENTS.md` first. Codex uses the same
canonical local bootstrap as humans and Claude: `bash scripts/codex-setup.sh`
delegates to `scripts/setup.sh`. The wrapper selects the source-pinned Node
runtime from nvm when already installed, including in non-interactive desktop
hook shells. Current pins are Node 24.24.0 and pnpm 9.15.9.

## Initial clone

The Codex Symphony `after_create` hook in `WORKFLOW.md` uses
`git clone --filter=blob:none git@github.com:JovieInc/Jovie.git .`.
It retains complete commit/tree ancestry, checks out the current tree, and
fetches older blobs on demand. It does not use shallow history or sparse
checkout, so the existing setup and offline-first frozen pnpm install still
see the full working tree. Existing desktop worktrees share their source
clone's objects; the setup hooks do not clone again.

This coding checkout is not a substitute for a full-blob security scan store.
Security Evidence retains its unfiltered head/base ancestry fetch and rejects
promisor stores: TruffleHog's internal local clone needs readable ancestry
beyond the diff's blobs. Its missing-object proof must pass before scanning.

## Desktop worktrees and hooks

`.codex/config.toml` enables `features.hooks`. `.codex/hooks.json` runs setup
on SessionStart and a cleanup report on Stop. Hooks resolve their script from
the Git root so sessions started in a subdirectory use the same entrypoint.

`.codex/environments/environment.toml` supplies desktop worktree setup,
cleanup, and common actions using the app's `script` and `[[actions]]` schema.
The previous `local-env.toml` used unsupported `commands` and action-table
fields; it has been replaced. Platform overrides use `win32`, `darwin`, and
`linux`. Windows setup delegates to `scripts/setup.ps1`.

Codex requires review and trust of each new or changed hook definition through
`/hooks`. A checked-in hook file or feature flag is not proof that it ran.
Do not fabricate trust hashes or bypass hook review. Manual setup remains
available before trust.

`scripts/setup.sh` and `scripts/agent/worktree-new` (the worktree pool) both
run `pnpm install` (husky / `prepare`) and `scripts/hooks/configure-git-hooks.sh`,
which then runs `scripts/hooks/verify-git-hooks.sh`. The verifier fails if
`core.hooksPath` is not `.husky` or if `.husky/pre-commit` or `.husky/pre-push`
is missing or not executable, so a fresh agent worktree cannot silently
commit or push around the hooks.

The normal setup path also attempts bounded GBrain health/index maintenance.
That is best effort and does not retrieve prior decisions or prove durable
writeback. Query GBrain explicitly before exploration; write durable findings
and verify the same slug after non-trivial work. Report failures as gaps.

## Secret-free cloud coding

Without Doppler, Codex Cloud uses the frozen dependency bootstrap and
the Codex Run action starts `pnpm dev:emulate`. In Claude Code remote sessions
and Codex Cloud, `pnpm dev` selects the same command. Setup itself exits after
preparing dependencies. Set `JOVIE_CODEX_SECRET_FREE=1` for cloud runners that
do not set a session marker. Configured Doppler sessions retain the existing
development command.

Use a local Docker daemon with access to `postgres:17`. Each launch migrates
a disposable database, seeds one artist and creates the Pro price from the
canonical offer. Open the printed sign-up URL and read the email code at the
printed Resend inbox. See [manual QA](apps/web/tests/e2e/README.md) for the
checkout and chat steps. Stop with Ctrl-C to discard local state.

Use this setup script for a published per-agent Codex Cloud environment that
checks out Jovie. Run it from the checkout with Bash, Node, and npm available.
If your environment is named Default, verify it is on the
[current Cloud platform](canon/FLEET.md) before editing it.

```bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

node_version="$(tr -d '[:space:]' < .nvmrc)"
pnpm_package="$(node -p 'require("./package.json").packageManager')"
toolchain_dir=/workspace/jovie-toolchain

npm install --prefix "$toolchain_dir" --no-audit --no-fund \
  "node@$node_version" "$pnpm_package"
export PATH="$toolchain_dir/node_modules/.bin:$PATH"
JOVIE_CODEX_SECRET_FREE=1 bash scripts/codex-setup.sh
```

The bootstrap checks both pins, installs frozen dependencies with optional
browser/ONNX downloads disabled, and propagates setup failures. Setup shell
exports expire when the script exits. In later command shells, prepend
`/workspace/jovie-toolchain/node_modules/.bin` to `PATH` through the cloud
Start skill. Rerun setup after a checkout changes the toolchain pins or lockfile.

Authenticated web tests/builds, browser E2E, database/migration checks, native
builds, and release acceptance require their own environments and receipts.
A dependency bootstrap does not certify them.

## Cleanup and archive

`bash scripts/codex-cleanup.sh` defaults to a report. Stop always forces this
mode, even if optional cleanup flags or `--apply` are supplied. It preserves
worktrees, source, dependencies, runtime allocations, caches, Git packs, and
shared Git registrations. A turn ending is not an allocation release.

Explicit `--apply` can retain completed generated artifacts under their
existing policy. Optional E2E cleanup requires both `--apply` and
`CODEX_CLEANUP_E2E_USERS=1`; the legacy Clerk cleanup does not delete Better
Auth users. `CODEX_ARCHIVE_ON_STOP=1` cannot make Stop delete a workspace.
`scripts/archive.sh` reports candidates and preserves unreleased allocations.
For managed Codex worktrees, use Codex's archive operation to save a recoverable
Git snapshot before removing the checkout.

## Models and verification

Start general implementation with GPT-6.1 Sol at medium and Claude Code with
Opus 5.5 at medium. Increase effort for a measured correctness gap. Keep model
choice in user/account configuration rather than forcing it on every teammate.
CLI profiles can preserve a focused cheaper model, deeper Sol reasoning, and
an Astra option. Discover supported models and efforts from the active client;
public provider documentation alone does not prove account access.

**Ship now:** medium effort as the routine starting point. **Re-evaluate when:**
representative tasks regress in correctness or require repeated repair.
**Then:** compare a higher effort or stronger model on those same tasks.

The CI bootstrap coverage command exercises version mismatches, missing tools,
install errors/signals, environment preservation, and SessionStart JSON:
`node --test --experimental-test-coverage
--test-coverage-include=scripts/codex-cloud-setup.mjs --test-coverage-lines=90
--test-coverage-branches=90 --test-coverage-functions=100
scripts/codex-cloud-setup.test.mjs`. Source PR and structural CI use the same
gate. Existing retention tests separately exercise cleanup/archive safety.

Finish line: after UI changes run `pnpm eyes:check` and put its `--pr-note` receipt in the PR body (advisory; `--review` only after approved synthetic-screenshot egress).
