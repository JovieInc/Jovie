#!/usr/bin/env bash

# Bounded read transport only. The caller still validates the successful body
# and decides the gate result. Exhausted/definitive failures remain unknown.
sentry_read_json() (
  set -euo pipefail
  response_file="$(mktemp)"
  trap 'rm -f "$response_file"' EXIT
  status=0
  # Retry-After can extend curl's delay. An outer deadline bounds all retries
  # and response reads to 55s, plus at most 1s before forced termination.
  timeout --signal=TERM --kill-after=1s 55s \
    curl --fail --silent --show-error \
    --connect-timeout 5 --max-time 15 \
    --retry 2 --retry-delay 1 --retry-max-time 40 \
    --output "$response_file" "$@" || status=$?
  if [ "$status" -ne 0 ]; then
    echo "::error::Bounded Sentry read failed; observation remains unknown." >&2
    exit "$status"
  fi
  if ! jq -se 'length == 1' "$response_file" >/dev/null; then
    echo "::error::Sentry response must contain exactly one JSON document; observation remains unknown." >&2
    exit 1
  fi
  # No partial response or failed-attempt body becomes numeric evidence.
  cat "$response_file"
)

# Sentry retired organizations/{org}/events-stats/ (HTTP 410 since
# 2026-12-16). Counts now come from events-timeseries with dataset=errors,
# whose body is {"timeSeries":[{"yAxis":"count()","values":[{"timestamp":ms,
# "value":n,"incomplete":bool}]}]}. A complete zero-filled minute series over
# [start, end) is evidence; absent, stale, duplicate, grouped, non-integer or
# malformed buckets are uncertainty, not zero. One bucket exactly at end is
# the next window's first minute and is never counted.
sentry_error_count() (
  set -euo pipefail
  response="$1"
  start_epoch="$2"
  end_epoch="$3"
  if ! jq -ser --argjson start "$start_epoch" --argjson end "$end_epoch" '
    (if length == 1 then .[0]
     else error("Sentry response must contain exactly one JSON document") end) |
    ($start * 1000) as $start_ms | ($end * 1000) as $end_ms |
    if (
      $start >= 0 and $end > $start and
      ($start % 60) == 0 and ($end % 60) == 0 and
      type == "object" and (.timeSeries | type == "array") and
      (.timeSeries | length) == 1 and
      (.timeSeries[0] | type == "object") and
      .timeSeries[0].yAxis == "count()" and
      ((.timeSeries[0].groupBy // []) | type == "array" and length == 0) and
      (.timeSeries[0].values | type == "array") and
      all(.timeSeries[0].values[];
        type == "object" and
        (.timestamp | type == "number") and
        .timestamp >= $start_ms and .timestamp <= $end_ms and
        (.timestamp % 60000) == 0 and
        (.value | type == "number") and .value >= 0 and
        .value == (.value | floor) and
        ((.incomplete // false) | type == "boolean")
      )
    ) then
      [.timeSeries[0].values[] | select(.timestamp < $end_ms)] as $window |
      [.timeSeries[0].values[] | select(.timestamp == $end_ms)] as $boundary |
      if (
        ($boundary | length) <= 1 and
        ($window | length) == (($end - $start) / 60) and
        all($window | to_entries[]; .value.timestamp == ($start_ms + .key * 60000))
      ) then $window | map(.value) | add
      else error("Sentry minute series is incomplete or invalid; observation remains unknown")
      end
    else error("Sentry minute series is incomplete or invalid; observation remains unknown")
    end
  ' <<<"$response"; then
    # Shape only, never values or tokens, so the next repair starts from facts.
    jq -sc '.[0] | {keys: (if type == "object" then keys else type end),
      series: (.timeSeries? | if type == "array" then length else null end),
      buckets: (.timeSeries?[0]?.values? | if type == "array" then length else null end),
      first: (.timeSeries?[0]?.values?[0]?.timestamp? // null),
      last: (.timeSeries?[0]?.values?[-1]?.timestamp? // null)}' \
      <<<"$response" >&2 2>/dev/null || true
    exit 1
  fi
)
