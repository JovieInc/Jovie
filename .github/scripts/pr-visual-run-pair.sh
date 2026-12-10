#!/usr/bin/env bash
# Sourced by the PR visual review capture job. Runs the two independent
# marketing suites concurrently and fails closed only after both have finished.

run_pr_visual_pair() {
  local first_status=0 second_status=0 first_pid second_pid
  "$1" &
  first_pid=$!
  "$2" &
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
