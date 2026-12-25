"""Prove and repair inherited color debt inside the existing fix-red lease."""
from __future__ import annotations

import json
import os
import re
from pathlib import Path


DESIGN_RATCHET_CLI = "scripts/design-system-source-ratchet.mjs"
DESIGN_RATCHET_EVALUATOR = "scripts/design-system-base-ratchet.mjs"
DESIGN_RATCHET_TOOLS = (
    DESIGN_RATCHET_CLI, DESIGN_RATCHET_EVALUATOR, "scripts/lib/design-rules/forced-caps.mjs",
)
DESIGN_RATCHET_COLOR_RULES = {"raw-hex-color", "raw-palette-class"}


def diagnose_design_ratchet(worktree: Path, source: str, target: str, target_branch: str, *, sh, log) -> dict:
    """Prove a clean exact source tree fails solely on inherited color identities."""
    receipt = {"source": source, "target": target, "status": "unproven"}

    def git(*args):
        return sh(["git", *args], cwd=worktree, log=log)

    head = git("rev-parse", "HEAD")
    clean = git("status", "--porcelain")
    tracking = git("rev-parse", "--verify", f"refs/remotes/origin/{target_branch}")
    if head.returncode or head.stdout.strip() != source or clean.returncode or clean.stdout:
        return {**receipt, "status": "source-not-exact-and-clean"}
    if tracking.returncode or tracking.stdout.strip() != target:
        return {**receipt, "status": "target-ref-missing-or-moved"}
    fork = git("merge-base", "--all", target, source)
    forks = fork.stdout.split()
    if fork.returncode or len(forks) != 1 or forks[0] == target:
        return {**receipt, "status": "no-single-stale-fork"}
    tools = git("diff", "--quiet", target, source, "--", *DESIGN_RATCHET_TOOLS)
    if tools.returncode:
        return {**receipt, "status": "ratchet-implementation-differs-from-target"}

    before = run_design_ratchet(worktree, target_branch, sh=sh, log=log)
    receipt.update(beforeExit=before.returncode, beforeStderr=before.stderr[-4000:])
    lines = before.stderr.splitlines()
    prefix = "new design identity: "
    if (before.returncode != 1 or len(lines) < 2
            or not lines[0].startswith("[design-system-source-ratchet] FAIL")
            or not all(line.startswith(prefix) for line in lines[1:])):
        return {**receipt, "status": "not-color-only-failure"}
    cli_identities = {line[len(prefix):] for line in lines[1:]}
    if any(len(parts := key.split("\t")) != 3 or parts[1] not in DESIGN_RATCHET_COLOR_RULES
           for key in cli_identities):
        return {**receipt, "status": "not-color-only-failure"}

    comparison = sh(["node", "--input-type=module", "-e", f"""
        import {{ evaluateBaseDesignRatchet }} from './{DESIGN_RATCHET_EVALUATOR}';
        const comparisons = process.argv.slice(1).map(baseRef => {{
            const {{ base, newIdentities }} = evaluateBaseDesignRatchet({{ baseRef }});
            return {{ base, newIdentities }};
        }});
        console.log(JSON.stringify(comparisons));
    """, target, source, forks[0]], cwd=worktree, log=log)
    if comparison.returncode:
        return {**receipt, "status": "comparison-failed", "comparisonStderr": comparison.stderr[-4000:]}
    against_target, against_source, against_fork = json.loads(comparison.stdout)
    if (against_target["base"] != target or against_source["base"] != source
            or against_fork["base"] != forks[0] or set(against_target["newIdentities"]) != cli_identities
            or against_source["newIdentities"]):
        return {**receipt, "status": "comparison-does-not-match-cli"}
    if against_fork["newIdentities"]:
        return {**receipt, "status": "source-adds-design-debt",
                "sourceNewIdentities": against_fork["newIdentities"][:20]}
    return {**receipt, "status": "inherited-target-drift", "fork": forks[0],
            "inheritedCount": len(cli_identities)}


def run_design_ratchet(worktree: Path, target_branch: str, *, sh, log):
    return sh(["node", DESIGN_RATCHET_CLI], cwd=worktree, log=log,
              env={**os.environ, "GITHUB_BASE_REF": target_branch,
                   "DESIGN_RATCHET_MERGE_BASE": ""})


def repair(lane, host, pr, worktree, log, receipt, boundary, charge):
    """Repair under the current fix-red lease, using a merge of the verified target tip."""
    sh = lane.sh
    proof = receipt["designRatchet"] = {"source": pr["headRefOid"], "status": "target-unavailable"}
    args = ["api", f"repos/{lane.REPO_SLUG}/pulls/{pr['number']}", "--jq",
            '[.head.sha, .base.repo.full_name, .base.ref]']
    view = lane.gh_call(args, priority="repair")
    if view.returncode:
        raise lane.RecoveryHandoff("design-ratchet: read the live PR target from GitHub", worktree)
    source, repo, branch = json.loads(view.stdout)
    if (source != pr["headRefOid"] or repo != lane.REPO_SLUG or not isinstance(branch, str)
            or sh(["git", "check-ref-format", f"refs/heads/{branch}"], cwd=worktree).returncode):
        raise lane.RecoveryHandoff("design-ratchet: verify the exact source and same-repository target", worktree)
    remote_ref = f"refs/heads/{branch}"
    tracking = f"refs/remotes/origin/{branch}"
    fetched = sh(["git", "fetch", "origin", f"{remote_ref}:{tracking}"], cwd=worktree, log=log)
    if fetched.returncode:
        proof.update(targetBranch=branch, fetchStderr=fetched.stderr[-4000:])
        raise lane.RecoveryHandoff(f"design-ratchet: refresh origin/{branch} before retrying", worktree)
    # The PR's recorded base SHA can lag its branch; only the fetched tip is evidence.
    tip = sh(["git", "rev-parse", "--verify", tracking], cwd=worktree, log=log)
    target = tip.stdout.strip()
    if tip.returncode or not re.fullmatch(r"[0-9a-f]{40}", target):
        raise lane.RecoveryHandoff(f"design-ratchet: resolve the fetched tip of origin/{branch}", worktree)
    proof["targetBranch"] = branch
    proof.update(diagnose_design_ratchet(worktree, source, target, branch, sh=sh, log=log))
    if proof["status"] in {"source-not-exact-and-clean", "target-ref-missing-or-moved"}:
        raise lane.RecoveryHandoff(f"design-ratchet: {proof['status']}; reconcile checkout and target", worktree)
    if proof["status"] != "inherited-target-drift":
        return False

    charge()
    boundary("before-design-ratchet-merge")
    merged = sh(["git", "merge", "--no-edit", target], cwd=worktree, log=log)
    if merged.returncode:
        proof.update(status="target-merge-failed", mergeOutput=(merged.stdout + merged.stderr)[-4000:])
        if not sh(["git", "rev-parse", "--verify", "MERGE_HEAD"], cwd=worktree).returncode:
            sh(["git", "merge", "--abort"], cwd=worktree, log=log)
        raise lane.RecoveryHandoff(f"design-ratchet: resolve the merge with origin/{branch}; see mergeOutput", worktree)
    merged_head = sh(["git", "rev-parse", "HEAD"], cwd=worktree, log=log)
    if merged_head.returncode:
        raise lane.RecoveryHandoff("design-ratchet: identify the verified merge candidate", worktree)
    after = run_design_ratchet(worktree, branch, sh=sh, log=log)
    proof.update(afterExit=after.returncode, afterStderr=after.stderr[-4000:])
    if after.returncode or f"/ base {target})" not in after.stdout:
        raise lane.RecoveryHandoff("design-ratchet: inspect CLI output after the target merge", worktree)
    boundary("before-install")
    lane.install_dependencies(host, worktree, log)

    live = boundary("before-design-ratchet-evidence")
    premise = {
        "Assumption": "The color identities were inherited from the fork and removed on the target.",
        "Falsifying test": "Compare the real source CLI failure with the target, source and fork identities, then rerun after merging the target.",
        "Result": f"{proof['inheritedCount']} inherited identities at {source[:12]} against {target[:12]}; the CLI passed after the merge.",
    }
    body = live["body"]
    if not re.search(r"<!--\s*customer-changelog/v1\b[\s\S]*?-->", body):
        raise lane.RecoveryHandoff("design-ratchet: record the PR's customer-changelog decision", worktree)
    try:
        updated = lane.pr_events.repair_evidence_body(pr, body, proof["beforeStderr"], premise=premise)
    except ValueError as error:
        raise lane.RecoveryHandoff(f"design-ratchet: repair PR evidence: {error}", worktree) from error
    if not lane.pr_events.red_section_complete(updated):
        raise lane.RecoveryHandoff("design-ratchet: record the original failing run in Red-before-green", worktree)
    if updated != body and not lane._publish_pr_body(host, pr, "design-ratchet", updated):
        raise lane.RecoveryHandoff("design-ratchet: publish the repair evidence before pushing", worktree)
    preflight = sh(lane.CANONICAL_GATE, cwd=worktree, log=log, timeout=900)
    proof["preflightExit"] = preflight.returncode
    if preflight.returncode:
        raise lane.RecoveryHandoff("design-ratchet: inspect the failed pre-push gate on the merge candidate", worktree)
    view = lane.gh_call(args, priority="repair")
    if view.returncode or json.loads(view.stdout) != [source, repo, branch]:
        raise lane.RecoveryHandoff("design-ratchet: revalidate against the updated PR target", worktree)
    remote_tip = sh(["git", "ls-remote", "--refs", "origin", remote_ref], cwd=worktree, log=log, timeout=60)
    if remote_tip.returncode or remote_tip.stdout.split() != [target, remote_ref]:
        raise lane.RecoveryHandoff("design-ratchet: target moved or is unavailable; revalidate the merge", worktree)
    candidate = merged_head.stdout.strip()
    if sh(["git", "merge-base", "--is-ancestor", source, candidate], cwd=worktree).returncode:
        raise lane.RecoveryHandoff("design-ratchet: candidate does not fast-forward the source", worktree)
    boundary("before-design-ratchet-push")
    pushed = sh(["git", "push", "-q", "origin", f"{candidate}:refs/heads/{pr['headRefName']}"], cwd=worktree, log=log)
    if pushed.returncode:
        raise lane.RecoveryHandoff("design-ratchet: inspect the rejected fast-forward push", worktree)
    proof["status"] = "merged-and-pushed"
    return True
