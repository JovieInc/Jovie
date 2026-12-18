#!/usr/bin/env bash

run_alias_budget_groups() {
  local guard=$1
  shift
  (( $# > 0 )) || return 1
  if (( $# == 1 )); then
    "$guard" "$1"
    return $?
  fi

  local logs midpoint first second first_status=0 second_status=0
  logs=$(mktemp -d) || return 1
  midpoint=$(( ($# + 1) / 2 ))
  "$guard" "${@:1:midpoint}" > "$logs/first" 2>&1 &
  first=$!
  "$guard" "${@:midpoint+1}" > "$logs/second" 2>&1 &
  second=$!
  wait "$first" || first_status=$?
  wait "$second" || second_status=$?
  printf 'Alias group 1 (exit %d)\n' "$first_status"
  cat "$logs/first"
  printf 'Alias group 2 (exit %d)\n' "$second_status"
  cat "$logs/second"
  rm -r "$logs"
  (( first_status == 0 && second_status == 0 ))
}
