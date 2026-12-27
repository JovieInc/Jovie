#!/usr/bin/env bash
# Sourced by the PR visual review capture job. Runs the two independent
# marketing suites concurrently and fails closed only after both have finished.
#
# Each suite is its own `playwright test` process. Playwright 1.60 writes the
# shared transform cache with a truncating writeFileSync, so two processes
# loading the same modules can read an empty compiled file and fail with
# "X is not a function". Give each suite its own PWTEST_CACHE_DIR.

run_pr_visual_pair() {
  local first_status=0 second_status=0 first_pid second_pid
  local cache_root="${PWTEST_CACHE_DIR:-${TMPDIR:-/tmp}/playwright-transform-cache-$(id -u)}"
  (
    export PWTEST_CACHE_DIR="${cache_root}-pair-1"
    mkdir -p "$PWTEST_CACHE_DIR"
    "$1"
  ) &
  first_pid=$!
  (
    export PWTEST_CACHE_DIR="${cache_root}-pair-2"
    mkdir -p "$PWTEST_CACHE_DIR"
    "$2"
  ) &
  second_pid=$!
  wait "$first_pid" || first_status=$?
  wait "$second_pid" || second_status=$?
  if [ "$first_status" -ne 0 ]; then
    echo "::error::Visual suite '$1' failed with exit code $first_status"
  fi
  if [ "$second_status" -ne 0 ]; then
    echo "::error::Visual suite '$2' failed with exit code $second_status"
  fi
  [ "$first_status" -eq 0 ] && [ "$second_status" -eq 0 ]
}
