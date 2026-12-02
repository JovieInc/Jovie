"""Verify and preview a squash-parent repair without changing the checkout."""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path


def squash_parent_merge(lane, worktree: Path, source: str, base: str, parent: str, squash: str, log) -> dict | None:
    """Prove a landed parent and compute its child merge without altering the checkout."""
    def git(*args):
        return lane.sh(["git", *args], cwd=worktree, log=log, timeout=60)

    def ancestor(older, newer):
        return git("merge-base", "--is-ancestor", older, newer).returncode

    if not all(re.fullmatch(r"[0-9a-f]{40}", sha) for sha in (source, base, parent, squash)):
        return None
    if (git("rev-parse", "HEAD").stdout.strip() != source or ancestor(base, source) != 1
            or ancestor(parent, base) != 1 or ancestor(squash, base) != 0):
        return None
    ancestry = git("rev-list", "--parents", "-1", squash)
    commits = ancestry.stdout.split()
    if ancestry.returncode or len(commits) != 2 or commits[0] != squash:
        return None
    landed = git("rev-parse", f"{squash}^{{tree}}")
    replay = git("merge-tree", "--write-tree", "--no-messages", commits[1], parent)
    if landed.returncode or replay.returncode or replay.stdout.strip() != landed.stdout.strip():
        return None
    # The parent may have advanced (including main syncs) after the child
    # branched. Only a unique shared tip outside main proves inherited work.
    shared = git("merge-base", "--all", source, parent)
    inherited = shared.stdout.strip()
    if shared.returncode or not re.fullmatch(r"[0-9a-f]{40}", inherited) or ancestor(inherited, base) != 1:
        return None
    merged = git("merge-tree", "--write-tree", "--no-messages", f"--merge-base={inherited}", source, base)
    proof = {"source": source, "base": base, "parentHead": parent, "parent": inherited, "squash": squash,
             "tree": None, "reviewableLines": None}
    if merged.returncode == 1:
        return proof
    tree = merged.stdout.strip()
    if merged.returncode or not re.fullmatch(r"[0-9a-f]{40}", tree):
        return None
    diff = git("diff", "--numstat", base, tree, "--")
    if diff.returncode:
        return None
    return {**proof, "tree": tree, "reviewableLines": lane.reviewable_lines(lane.parse_numstat(diff.stdout))}


def find_squash_parent(lane, pr: dict, worktree: Path, log) -> dict | None:
    """Treat PR references as discovery hints. GitHub metadata and Git prove identity."""
    if pr.get("baseRefName") != "main":
        return None
    references = re.findall(rf"https://github\.com/{re.escape(lane.REPO_SLUG)}/pull/([1-9][0-9]*)|"
                            r"(?<![\w/])#([1-9][0-9]*)", pr.get("body") or "", re.I)
    numbers = [number for number in dict.fromkeys(url or inline for url, inline in references)
               if number != str(pr["number"])]
    if not numbers or len(numbers) > 5:
        return None
    try:
        base = lane.sh(["git", "rev-parse", "origin/main"], cwd=worktree, log=log, timeout=30)
        if base.returncode:
            return None
        proofs = []
        for number in numbers:
            result = lane.pr_events.api_gh(["api", f"repos/{lane.REPO_SLUG}/pulls/{number}"], timeout=30)
            if result.returncode:
                continue
            parent = json.loads(result.stdout)
            if (parent["number"] != int(number) or parent["merged"] is not True
                    or parent["base"]["ref"] != "main"
                    or parent["base"]["repo"]["full_name"].lower() != lane.REPO_SLUG.lower()
                    or parent["head"]["repo"]["full_name"].lower() != lane.REPO_SLUG.lower()):
                continue
            head, squash = parent["head"]["sha"], parent["merge_commit_sha"]
            if not all(isinstance(sha, str) and re.fullmatch(r"[0-9a-f]{40}", sha) for sha in (head, squash)):
                continue
            if lane.sh(["git", "cat-file", "-e", f"{head}^{{commit}}"], cwd=worktree, log=log, timeout=30).returncode:
                # A merged parent branch may be deleted or have advanced after
                # the child branched. Fetch the reviewed object by exact SHA.
                if lane.sh(["git", "fetch", "-q", "--no-tags", "--no-write-fetch-head", "origin", head],
                      cwd=worktree, log=log, timeout=60).returncode:
                    continue
            proof = squash_parent_merge(lane, worktree, pr["headRefOid"], base.stdout.strip(), head, squash, log)
            if proof:
                proofs.append({**proof, "pr": int(number)})
        return proofs[0] if len(proofs) == 1 else None
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError):
        return None


def prompt_lines(parent: dict) -> list[str]:
    problem = [
        f"Git verified merged parent PR #{parent['pr']} ({parent['parentHead']}, squash {parent['squash']}).",
        f"Reconcile before assessing size. Source is {parent['source']} and main is {parent['base']}.",
        "Recheck both remote SHAs and the PR base before starting. Stop if they changed.",
        f"From the exact clean source checkout run git merge --no-ff --no-commit {parent['base']}.",
        f"Use {parent['parent']} as the common ancestor when reviewing conflicts.",
    ]
    if parent["tree"]:
        problem += [
            f"Git's clean three-way result is tree {parent['tree']} with "
            f"{parent['reviewableLines']} reviewable lines against {parent['base']}.",
            "For this clean result only, apply it to the in-progress merge with "
            f"git read-tree --reset -u {parent['tree']}. Verify git write-tree matches before committing.",
        ]
    else:
        problem += ["The parent-based merge has unresolved conflicts. Preserve both sides and leave "
                    "unknown hunks unresolved. There is no verified size until the merge is resolved."]
    problem += [
        "Verify the merge has the exact source and main commits as parents, run the ordinary "
        "checks and size gate against main on the resulting tree. Before a fast-forward push, "
        "recheck the remote source and main SHAs and the PR base.",
        "",
    ]
    return problem
