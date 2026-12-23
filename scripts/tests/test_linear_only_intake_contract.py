from pathlib import Path
import re
ROOT = Path(__file__).resolve().parents[2]
WF = ROOT / ".github" / "workflows"
RETIRED = "if: ${{ github.event_name == '__retired_linear_only__' }}"
def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")

def block(text: str, indent: int, name: str) -> str:
    prefix = " " * indent
    match = re.search(
        rf"^{prefix}{re.escape(name)}:\n(.*?)(?=^{prefix}[A-Za-z0-9_-]+:\n|\Z)",
        text, re.MULTILINE | re.DOTALL,
    )
    assert match, f"missing block: {name}"
    return match.group(1)

ISSUE_WRITES = ("issues: write", "gh issue", "issues.create", "issues.update", "/issues")

def assert_writes_no_issues(text: str) -> None:
    assert not [token for token in ISSUE_WRITES if token in text]

def step(text: str, name: str) -> str:
    marker = f"      - name: {name}\n"
    assert marker in text
    tail = text.split(marker, 1)[1]
    return tail.split("\n      - name:", 1)[0]

# GitHub Issues is off for this repository, so these calls can only fail. Reads,
# labels and pull request comments also use the issues API and stay allowed.
ISSUE_FILING = re.compile(
    r"\bissue\s+(?:create|edit|close|reopen|comment)\b"
    r"|\bissues\.(?:create|update)\s*\("
    r"|\b(?:createIssue|updateIssue)\b"
    r"|(?:POST|--method post)\b[^\n]*/issues[\"'\s]"
)
# JOVI-585 removes this one with the paused lane's own change (JOV-17933).
KNOWN_ISSUE_FILERS = {"workflows/visual-regression.yml"}

def files_github_issues(text: str) -> bool:
    live = [
        part
        for part in re.split(r"^(?=\s+- [a-z]+:)", text, flags=re.MULTILINE)
        if RETIRED not in part
    ]
    code = "\n".join(
        line for part in live for line in part.splitlines()
        if not line.lstrip().startswith("#")
    )
    return ISSUE_FILING.search(code) is not None

def test_no_workflow_files_a_github_issue() -> None:
    github = ROOT / ".github"
    paths = [*github.glob("workflows/*.y*ml"), *github.glob("actions/**/action.y*ml")]
    assert len(paths) > 50
    filers = {
        path.relative_to(github).as_posix()
        for path in paths
        if files_github_issues(read(path))
    }
    assert filers == KNOWN_ISSUE_FILERS

def test_retired_github_issue_dispatchers_stay_deleted() -> None:
    for name in ("github-ai-dispatcher.yml", "github-ai-orchestrator.yml", "agent-tick.yml"):
        assert not (WF / name).exists(), name

def test_workflow_issue_writers_are_removed_or_hard_retired() -> None:
    retired_steps = {
        "production-controller-health.yml": ["Open one manual-recovery incident"],
        "runner-health-monitor.yml": ["Open one fixed-runner degradation incident"],
    }
    for name, steps in retired_steps.items():
        workflow = read(WF / name)
        assert "issues: write" not in workflow
        assert all(RETIRED in step(workflow, item) for item in steps)
    # JOV-6507 deleted the retired GitHub filing steps. Require their current
    # Linear replacement without demanding that dead writers be restored.
    flakiness = read(WF / "test-flakiness-report.yml")
    assert_writes_no_issues(flakiness)
    filing = step(flakiness, "File Linear remediation when the ratchet is red")
    assert "scripts/flaky-test-filing-intake.mjs" in filing
    assert "LINEAR_API_KEY:" in filing
    # The coverage audit's GitHub-issue failure notifier was deleted outright
    # (Slack is the failure channel), so assert it cannot write issues at all.
    coverage = read(WF / "test-coverage-audit.yml")
    assert_writes_no_issues(coverage)
    assert "      - name: Notify on failure\n" not in coverage
    assert "Slack alert on failure" in coverage
    observability = read(WF / "observability-issue.yml")
    assert "issues: write" not in observability
    assert "observability-issue-linear.mjs" in observability
    assert "observability-issue-github.mjs" not in observability
    assert "LINEAR_API_KEY" in observability
    assert RETIRED not in block(observability, 2, "sync-issue")
    cost = read(WF / "cost-anomaly-gate.yml")
    assert "issues: write" not in cost and "Prepare Linear-only anomaly receipt" in cost
    assert RETIRED in step(cost, "Create one open cost-anomaly incident")
    visual = read(WF / "pr-visual-review.yml")
    assert_writes_no_issues(visual)
    assert "github-ai-orchestrator.yml" not in visual
    # JOV-6232 retired the paid model `review` job. Any other job may join the
    # lane, but none may hold a write permission (issues, dispatch) or a secret.
    jobs = block(visual, 0, "jobs")
    names = re.findall(r"^  ([A-Za-z0-9_-]+):\n", jobs, re.MULTILINE)
    assert "capture" in names and "review" not in names
    assert "\npermissions: {}\n" in visual
    assert re.findall(r"^.*(?::\s*[\"']?write\b|write-all).*$", visual, re.MULTILINE) == []
    assert re.findall(r"\bsecrets\s*[.\[]|secrets:\s*inherit", visual) == []

def test_active_facades_are_linear_only_and_fail_closed() -> None:
    legacy = read(ROOT / "scripts/lib/tracker.mjs")
    assert "GITHUB_ISSUE_INTAKE_RETIRED = true" in legacy
    for name in ("buildIssueCreateArgs", "fileGithubIssue", "shouldMirrorLinear", "claimIssue", "finalizeIssueClaim", "transitionIssue", "queryTodoIssues", "shouldDispatchIssue"):
        prefix = legacy.split(f"export function {name}", 1)[1][:500]
        assert "if (GITHUB_ISSUE_INTAKE_RETIRED)" in prefix
    dispatch = legacy.split("export function shouldDispatchIssue", 1)[1]
    assert dispatch.index("return false") < dispatch.index("issue.labels")
    qa = read(ROOT / "scripts/qa-swarm/propose.mjs")
    assert "fileLinearIssue" in qa and "fileGithubIssue" not in qa
    golden = read(ROOT / "scripts/golden-path-lock.mjs")
    coordinator = read(ROOT / "scripts/lib/golden-path-lock.mjs")
    intake = read(ROOT / "scripts/lib/golden-path-intake.mjs")
    shared = read(ROOT / "scripts/lib/linear-issue-intake.mjs")
    assert "upsertLinearIssueByTitleFingerprint" in intake and "createGithubIssue" not in intake
    # JOV-5966: fail-closed fingerprint dedupe before create lives in the
    # shared primitive; the golden-path intake wraps it and skips Triage.
    assert "createStateName: 'Todo'" in intake
    assert shared.index("query FindIssueByFingerprint") < shared.index("mutation CreateDedupedLinearIssue")
    # JOV-6827 moved durable intake and dispatch into executeAutofix. Follow
    # the CLI delegation and the coordinator instead of the old inline body.
    imported = re.search(r"import \{([^}]+)\} from './lib/golden-path-lock\.mjs';", golden)
    assert imported and "executeAutofix," in imported.group(1)
    assert "import { createGoldenPathLinearIssue } from './golden-path-intake.mjs';" in coordinator
    assert "createGithubIssue" not in golden and "createGithubIssue" not in coordinator
    observability_linear = read(ROOT / "scripts/observability-issue-linear.mjs")
    assert "upsertLinearIssueByTitleFingerprint" in observability_linear
    assert "api.github.com" not in observability_linear
    synthetic = read(ROOT / "scripts/synthetic-monitoring-intake.mjs")
    assert "upsertLinearIssueByTitleFingerprint" in synthetic
    assert "api.github.com" not in synthetic
    cli_autofix = golden.split("async function runAutofix", 1)[1]
    assert "const result = await executeAutofix({" in cli_autofix
    assert "if (result.stage === 'linear_intake')" in cli_autofix
    autofix = coordinator.split("export async function executeAutofix", 1)[1]
    gate = autofix.index("if (!linear.ok)")
    assert autofix.index("await createGoldenPathLinearIssue(") < gate
    assert gate < autofix.index("await jsonRequest(")

def test_local_and_manual_github_issue_shippers_are_source_guarded() -> None:
    launch = read(ROOT / "scripts/create-launch-issues.sh")
    assert launch.index("exit 78") < launch.index("gh issue create")
    for name in ("plan2issues.mjs", "plan2issues.v2.mjs"):
        source = read(ROOT / ".github/scripts" / name)
        assert source.index("GITHUB_ISSUE_INTAKE_RETIRED = true") < source.index("octo.rest.issues.create(")
    sync = read(ROOT / "scripts/observability-issue-github.mjs")
    body = sync.split("export async function syncObservabilityIssue", 1)[1]
    assert body.index("GITHUB_OBSERVABILITY_ISSUE_SYNC_RETIRED") < body.index("findIssueByFingerprint")

def test_reporting_and_instructions_cannot_restore_canonical_github_intake() -> None:
    report = read(WF / "agent-harness-health-report.yml")
    menu = read(ROOT / "apps/macos/MenuMonitor/Sources/MenuMonitor/ShippingStatusStore.swift")
    assert "gh issue" not in report and "GitHub Issues are historical" in report
    assert "githubIssueFallbackRetired = true" in menu
    assert menu.count("fetchGitHubInProgressCount") == 1
    assert "no GitHub Issue fallback" in menu
    copilot = read(ROOT / ".github/copilot-instructions.md")
    assert "Canonical intake**: Linear only" in copilot
    assert "gh issue create *" not in read(ROOT / ".claude/settings.json")
    ship = read(ROOT / ".agents/skills/gstack/ship/SKILL.md")
    assert "gh issue create" not in ship and "Never fall back to a GitHub" in ship
