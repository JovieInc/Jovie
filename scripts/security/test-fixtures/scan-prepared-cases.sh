# Prepared range mode: TruffleHog reads the rewritten template through the
# clone wrapper and findings are mapped back to original commits before
# classification.
PREPARED_ROOT="$TEST_ROOT/prepared"
mkdir -p "$PREPARED_ROOT/.git/security-scan" "$PREPARED_ROOT/wrapper-bin" "$PREPARED_ROOT/template/.git"
printf '%s\n' "$PREPARED_ROOT/template" >"$PREPARED_ROOT/.git/security-scan/repo"
printf '%s\n' '1111111111111111111111111111111111111111' >"$PREPARED_ROOT/.git/security-scan/base"
printf '%s\n' '0123456789abcdef0123456789abcdef01234567' >"$PREPARED_ROOT/.git/security-scan/original-base"
printf '%s %s\n' '2222222222222222222222222222222222222222' "$IN_RANGE_COMMIT" >"$PREPARED_ROOT/.git/security-scan/commit-map"
printf '%s\n' "$PREPARED_ROOT/wrapper-bin" >"$PREPARED_ROOT/.git/security-scan/wrapper"
printf '#!/usr/bin/env bash\nexit 0\n' >"$PREPARED_ROOT/wrapper-bin/git"
chmod +x "$PREPARED_ROOT/wrapper-bin/git"
export SCAN_TEST_GIT_DIR="$PREPARED_ROOT/.git"
export TRUFFLEHOG_ARGS="$PREPARED_ROOT/trufflehog-args"
export TRUFFLEHOG_PATH="$PREPARED_ROOT/trufflehog-path"
status="$(run_scenario prepared "$IN_RANGE_COMMIT" '2222222222222222222222222222222222222222')"
[[ $status -eq 183 ]] || fail "prepared finding must fail on mapped in-range commit: $status"
grep -q -- '--since-commit 1111111111111111111111111111111111111111' "$TRUFFLEHOG_ARGS" \
  || fail 'prepared scan must use the rewritten base commit'
grep -q "file://$PREPARED_ROOT/template" "$TRUFFLEHOG_ARGS" \
  || fail 'prepared scan must read the rewritten template repository'
grep -q "$PREPARED_ROOT/wrapper-bin" "$TRUFFLEHOG_PATH" \
  || fail 'prepared scan must put the clone wrapper first on PATH'
grep -q "Commit: $IN_RANGE_COMMIT" "$TEST_ROOT/prepared.output" \
  || fail 'prepared finding must be mapped back to the original commit'
if grep -q '2222222222222222222222222222222222222222' "$TEST_ROOT/prepared.output"; then
  fail 'prepared finding must not expose the rewritten commit id'
fi
status="$(run_scenario prepared "$IN_RANGE_COMMIT" '3333333333333333333333333333333333333333')"
[[ $status -ne 0 ]] || fail 'unmapped prepared commit must fail closed'
grep -q 'Prepared secret scan mapping failed' "$TEST_ROOT/prepared.output" \
  || fail 'unmapped prepared commit lacks the explicit mapping failure'
unset SCAN_TEST_GIT_DIR TRUFFLEHOG_ARGS TRUFFLEHOG_PATH
