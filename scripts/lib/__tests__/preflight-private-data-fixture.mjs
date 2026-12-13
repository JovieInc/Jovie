export const FETCH_ONLY_PY = 'import sys\nsys.exit(0)\n';
export const PRIVATE_SCAN_PY = `import os, pathlib, subprocess, sys
base = os.environ["PR_BASE_SHA"]
head = os.environ["HEAD_SHA"]
assert os.environ["EVENT_NAME"] == "pull_request"
assert os.environ["FULL_TREE"] == "false"
assert os.environ["FAIL_ON_FINDINGS"] == "true"
assert os.environ["EXTRA_PATHS"] == "^fixture-denied/"
assert os.environ["EXTRA_CONTENT"] == "fixture-extra-content"
assert subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip() == head
paths = subprocess.check_output(["git", "diff", "--name-only", base, head], text=True).splitlines()
findings = []
for name in paths:
    file = pathlib.Path(name)
    if name == ".env":
        findings.append(("env-file", name))
    if file.is_file() and "PRIVATE_DATA_CANARY" in file.read_text(errors="ignore"):
        findings.append(("fixture-content", name))
for rule, name in findings:
    print(f"private-data-guard rule={rule} file={name}")
print(f"private-data-guard scanned: {len(findings)} finding(s)")
sys.exit(1 if findings else 0)
`;

export function privateWorkflowFixture(script = PRIVATE_SCAN_PY) {
  const step = (name, source) =>
    [
      `      - name: ${name}`,
      '        run: |',
      "          python3 - <<'PY'",
      ...source
        .trimEnd()
        .split('\n')
        .map(line => `          ${line}`),
      '          PY',
    ].join('\n');
  return [
    'jobs:',
    '  guard:',
    '    steps:',
    step('Fetch exact comparison base', FETCH_ONLY_PY),
    step('Scan for private data', script),
    '',
  ].join('\n');
}
