#!/usr/bin/env bash
# Golden Path walk against the Stripe TEST-safe staging alias (staging.jov.ie).
#
# One implementation shared by:
#   - production-release.yml  staging-golden-path-walk  (pre-promotion gate;
#     WALK_EXPECTED_SHA is the candidate, so the walk is bound to that SHA)
#   - postdeploy-probes.yml   auth-smoke canary walk    (post-deploy; no
#     WALK_EXPECTED_SHA, so it walks whatever staging serves, as before)
#
# Steps (WALK_STEPS, comma separated, default "surface,claim-checkout"):
#   surface         homepage loads, public JS is pk_test-only, the dogfood TEST
#                   price is offered, build-info names a commit SHA
#   signup-shell    anonymous /signup and /signin render the live auth shell
#   claim-checkout  real OTP sign-in -> checkout session -> signed Stripe TEST
#                   webhook -> activation (apps/web canary-claim-checkout spec)
#
# Binding to the SHA: when WALK_EXPECTED_SHA is set, staging must serve exactly
# that SHA before the walk and after it. If the alias moved on, the result is
# state=superseded (not a pass, not a Golden Path failure).
#
# Result: when WALK_RESULT_FILE is set, a JSON object
#   {schema, state: passed|failed|superseded, failingStep, expectedSha,
#    observedSha, steps: [...]}
# is written there. Exit 0 for passed/superseded, 1 for failed.
#
# Secrets (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, DOPPLER_TOKEN,
# STAGING_DOPPLER_TOKEN, PLAYWRIGHT_VERCEL_BYPASS_SECRET) arrive through the caller's env only and are
# never printed.
# Callers run this with `bash -e`; every failure below is handled explicitly so
# that it lands in the result file instead of aborting the script.
set +e
set -uo pipefail

GITHUB_WORKSPACE="${GITHUB_WORKSPACE:-$(git rev-parse --show-toplevel)}"
REPO_ROOT="$GITHUB_WORKSPACE"
CANARY_BASE_URL='https://staging.jov.ie'
CANARY_TEST_PRICE='price_1USkjzASl9B9udHvEYkZLYZp'
WALK_STEPS="${WALK_STEPS:-surface,claim-checkout}"
WALK_EXPECTED_SHA="${WALK_EXPECTED_SHA:-}"
TMP_DIR="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"

state=passed
failing_step=''
observed_sha=''
completed_steps=()

write_result() {
  [ -n "${WALK_RESULT_FILE:-}" ] || return 0
  local steps_json
  steps_json="$(printf '%s\n' "${completed_steps[@]:-}" | jq -R . | jq -s 'map(select(. != ""))')"
  jq -n \
    --arg state "$state" \
    --arg failingStep "$failing_step" \
    --arg expectedSha "$WALK_EXPECTED_SHA" \
    --arg observedSha "$observed_sha" \
    --argjson steps "$steps_json" \
    '{schema: "jovie.golden-path-walk/v1", state: $state, failingStep: $failingStep,
      expectedSha: $expectedSha, observedSha: $observedSha, steps: $steps}' \
    > "$WALK_RESULT_FILE"
}

finish() {
  write_result
  case "$state" in
    failed) echo "::error::Golden Path walk failed at step '$failing_step'."; exit 1 ;;
    superseded) echo "::notice::Golden Path walk superseded: staging serves ${observed_sha:-unknown}, not ${WALK_EXPECTED_SHA}."; exit 0 ;;
    *) exit 0 ;;
  esac
}

fail() {
  state=failed
  failing_step="$1"
  finish
}

# Post-deploy canary: a landed build that predates the spec has no walk to run.
if [ "${WALK_SKIP_IF_SPEC_MISSING:-}" = true ] &&
  [ ! -f "$REPO_ROOT/apps/web/tests/e2e/canary-claim-checkout.spec.ts" ]; then
  echo "::notice::Landed build predates canary-claim-checkout.spec.ts; JOV-9826 walk skipped for it."
  exit 0
fi

wants() { [[ ",$WALK_STEPS," == *",$1,"* ]]; }

read_staging_sha() {
  CANARY_BASE_URL="$CANARY_BASE_URL" node -e '
    (async () => {
      const res = await fetch(`${process.env.CANARY_BASE_URL}/api/health/build-info`, {
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) process.exit(1);
      const sha = (await res.json()).commitSha || "";
      if (!/^[0-9a-f]{40}$/.test(sha)) process.exit(1);
      process.stdout.write(sha);
    })().catch(() => process.exit(1));
  '
}

# True (0) when the alias demonstrably moved to another commit. An unreadable
# build-info is not "moved": the caller keeps the failure it already has.
alias_moved_on() {
  [ -n "$WALK_EXPECTED_SHA" ] || return 1
  local now
  now="$(read_staging_sha)" || return 1
  observed_sha="$now"
  [ "$now" != "$WALK_EXPECTED_SHA" ]
}

# --- surface ---------------------------------------------------------------
if wants surface; then
  probed_sha="$(
    CANARY_BASE_URL="$CANARY_BASE_URL" CANARY_TEST_PRICE="$CANARY_TEST_PRICE" node - <<'NODE'
const host = process.env.CANARY_BASE_URL.replace(/\/$/, '');
const price = process.env.CANARY_TEST_PRICE;
const get = async (path) => {
  const res = await fetch(`${host}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}`);
  return res;
};
const html = await (await get('/')).text();
const srcs = [...html.matchAll(/\/_next\/static\/[^"']+\.js/g)].map((m) => m[0]).slice(0, 60);
const mode = new Set();
for (const src of srcs) {
  try {
    const body = await (await get(src)).text();
    if (body.includes('pk_test_')) mode.add('pk_test');
    if (body.includes('pk_live_')) mode.add('pk_live');
  } catch {
    /* ignore chunk fetch errors */
  }
}
if (!mode.has('pk_test') || mode.has('pk_live')) {
  console.error(
    `::error::Canary TEST surface is not pk_test-only (saw ${[...mode].sort().join(',') || 'none'}); refusing paid walk.`
  );
  process.exit(1);
}
const options = await (await get('/api/stripe/pricing-options')).json();
const ids = (options.pricingOptions || []).map((o) => o.priceId);
if (!ids.includes(price)) {
  console.error(
    `::error::Canary TEST surface pricing-options missing dogfood TEST price ${price}; refusing paid walk.`
  );
  process.exit(1);
}
const bi = await (await get('/api/health/build-info')).json();
const sha = bi.commitSha || '';
if (!sha) {
  console.error('::error::Canary TEST surface build-info missing commitSha.');
  process.exit(1);
}
console.error(
  `canary_test_surface_ok origin=${host} sha=${sha} env=${bi.environment} price=${price}`
);
process.stdout.write(sha);
NODE
  )"
  probe_status=$?
  if [ "$probe_status" -ne 0 ] || [ -z "$probed_sha" ]; then
    # A probe failure while the alias is on another commit is supersession.
    if alias_moved_on; then
      state=superseded
      finish
    fi
    fail surface
  fi
  observed_sha="$probed_sha"
  if [ -n "$WALK_EXPECTED_SHA" ] && [ "$probed_sha" != "$WALK_EXPECTED_SHA" ]; then
    state=superseded
    finish
  fi
  completed_steps+=(surface)
fi

# The SHA every browser step is bound to: the candidate when one is given,
# otherwise whatever staging served at probe time (post-deploy behaviour).
bound_sha="${WALK_EXPECTED_SHA:-$observed_sha}"
if [ -z "$bound_sha" ]; then
  bound_sha="$(read_staging_sha)" || fail surface
  observed_sha="$bound_sha"
fi

# Run one Playwright invocation; require that tests really ran (a soft-skipped
# spec exits 0 and must never count as a pass).
run_playwright_step() {
  local name="$1"; shift
  local report="$TMP_DIR/golden-path-${name}.json"
  rm -f "$report"
  (
    cd "$REPO_ROOT/apps/web" || exit 1
    PLAYWRIGHT_JSON_OUTPUT_FILE="$report" PLAYWRIGHT_JSON_OUTPUT_NAME="$report" \
      "$@"
  )
  local status=$?
  if [ "$status" -ne 0 ]; then
    return "$status"
  fi
  # Strict no-soft-skip accounting applies to the pre-promotion gate only; the
  # post-deploy canary keeps its original exit-code-only semantics.
  [ -n "$WALK_EXPECTED_SHA" ] || return 0
  node -e '
    const s = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).stats ?? {};
    const ok = s.expected >= 1 && !s.unexpected && !s.skipped;
    if (!ok) console.error(`::error::Golden Path step ran no passing tests cleanly (stats ${JSON.stringify(s)}).`);
    process.exit(ok ? 0 : 1);
  ' "$report"
}

# --- signup-shell ----------------------------------------------------------
# Signup is direct from the homepage (founder decision 2026-11-28). The spec
# supports both shapes through FEATURE_PUBLIC_SIGNUP_CLOSED; do not hard-code
# either: ask staging where /signup settles, so the walk follows the live
# behaviour while a waitlist/invite gate may still exist and needs no change
# when it is removed.
signup_closed_flag() {
  CANARY_BASE_URL="$CANARY_BASE_URL" node -e '
    fetch(`${process.env.CANARY_BASE_URL}/signup`, { redirect: "follow", signal: AbortSignal.timeout(30000) })
      .then(res => process.stdout.write(/\/waitlist\/?$/.test(new URL(res.url).pathname) ? "true" : "false"))
      .catch(() => process.stdout.write("false"));
  '
}
if wants signup-shell; then
  signup_closed="$(signup_closed_flag)"
  # This anonymous probe uses neither Vercel bypass cookies nor auth setup.
  # Only producers that capture dynamic credentials should request a receipt.
  run_playwright_step signup-shell \
    env -u PLAYWRIGHT_DYNAMIC_SECRETS_FILE -u PLAYWRIGHT_VERCEL_BYPASS_SECRET \
      CI=true BASE_URL="$CANARY_BASE_URL" PLAYWRIGHT_TEST_BASE_URL="$CANARY_BASE_URL" E2E_SKIP_WEB_SERVER=1 \
      EXPECTED_VERCEL_DEPLOYMENT_ORIGIN="$CANARY_BASE_URL" \
      EXPECTED_VERCEL_ENVIRONMENT=preview \
      EXPECTED_COMMIT_SHA="$bound_sha" \
      FEATURE_PUBLIC_SIGNUP_CLOSED="$signup_closed" \
      node "$GITHUB_WORKSPACE/.github/scripts/guard-playwright-artifacts.mjs" --run -- \
        pnpm exec playwright test tests/e2e/canary-auth-signup-onboarding.spec.ts \
          --grep 'signup lands on|signin /signin renders' \
          --project=chromium --no-deps --reporter=line,json --workers=1
  if [ $? -ne 0 ]; then
    if alias_moved_on; then state=superseded; finish; fi
    fail signup-shell
  fi
  completed_steps+=(signup-shell)
fi

# --- claim-checkout --------------------------------------------------------
if wants claim-checkout; then
  # A skipped Stripe TEST custody must be loud here, never a green soft-skip.
  if [ -n "$WALK_EXPECTED_SHA" ] && { [ -z "${STRIPE_SECRET_KEY:-}" ] || [ -z "${STRIPE_WEBHOOK_SECRET:-}" ]; }; then
    echo "::error::Stripe TEST custody (STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET) is missing in this environment."
    fail claim-checkout
  fi
  # staging.jov.ie runs on the isolated stg database, so its sign-in OTP is
  # written there. Reading it from prd timed out every run (JOV-16647).
  # run-staging-canary.ts keeps prd DATABASE_URL only as the independent host
  # reference, loads stg DATABASE_URL with the existing staging Doppler
  # custody, proves the alias serves the exact deploy-staging deployment on
  # that database, then strips every Doppler token before the browser runs.
  # Stripe TEST fixtures match claim-checkout-dogfood.yml (not Doppler):
  # price + test account are public fixtures; keys come from GH secrets.
  if [ -n "$WALK_EXPECTED_SHA" ] && { [ -z "${STAGING_DOPPLER_TOKEN:-}" ] || [ -z "${PROD_CERT_DEPLOYMENT_ID:-}" ]; }; then
    echo "::error::Staging DB custody (STAGING_DOPPLER_TOKEN) or the exact staging deployment ID (PROD_CERT_DEPLOYMENT_ID) is missing; the OTP read cannot be bound to staging."
    fail claim-checkout
  fi
  run_playwright_step claim-checkout \
    doppler run --project jovie-web --config prd \
      --only-secrets=CRON_SECRET,DATABASE_URL \
      --no-fallback -- env -u DOPPLER_TOKEN \
        CI=true BASE_URL="$CANARY_BASE_URL" PLAYWRIGHT_TEST_BASE_URL="$CANARY_BASE_URL" E2E_SKIP_WEB_SERVER=1 \
        EXPECTED_VERCEL_DEPLOYMENT_ORIGIN="$CANARY_BASE_URL" \
        EXPECTED_VERCEL_ENVIRONMENT=preview \
        EXPECTED_COMMIT_SHA="$bound_sha" \
        PROD_CERT_DEPLOYMENT_ID="${PROD_CERT_DEPLOYMENT_ID:-}" \
        STAGING_DOPPLER_TOKEN="${STAGING_DOPPLER_TOKEN:-}" \
        STAGING_CANARY_KEEP_RESET_BEARER=1 \
        PLAYWRIGHT_DYNAMIC_SECRETS_FILE="$TMP_DIR/playwright-dynamic-cookie-values" \
        STRIPE_SECRET_KEY="${STRIPE_SECRET_KEY:-}" \
        STRIPE_WEBHOOK_SECRET="${STRIPE_WEBHOOK_SECRET:-}" \
        STRIPE_TEST_ACCOUNT_ID=acct_1T1DV0ASl9B9udHv \
        STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY=price_1USkjzASl9B9udHvEYkZLYZp \
        node --import tsx "$GITHUB_WORKSPACE/apps/web/scripts/run-staging-canary.ts" -- \
          node "$GITHUB_WORKSPACE/.github/scripts/guard-playwright-artifacts.mjs" --run -- \
            pnpm exec playwright test tests/e2e/canary-claim-checkout.spec.ts --project=chromium --no-deps --reporter=line,json --workers=1
  if [ $? -ne 0 ]; then
    if alias_moved_on; then state=superseded; finish; fi
    fail claim-checkout
  fi
  completed_steps+=(claim-checkout)
fi

# The alias must still serve the candidate after the walk: a pass observed
# across two builds proves neither.
if alias_moved_on; then
  state=superseded
fi
finish
