#!/usr/bin/env bash
# Golden Path walk against the Stripe TEST-safe staging alias (staging.jov.ie).
#
# Current caller: production-release.yml, staging-golden-path-walk.
# WALK_EXPECTED_SHA and PROD_CERT_DEPLOYMENT_ID bind the qualification to
# the exact staged deployment. The policy gate decides release admission;
# the walk receipt always retains the measured qualification state.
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
#   {schema, state: passed|failed|unavailable|superseded, failingStep,
#    expectedSha, observedSha, observedDeploymentId, steps, unavailableReason}
# is written there. Failed exits 1; passed/superseded/unavailable exit 0.
# A zero exit is a recorded outcome, never a substitute for state=passed.
#
# Secrets (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, DOPPLER_TOKEN,
# STAGING_DOPPLER_TOKEN) arrive through the caller's env only and are
# never printed.
# Callers run this with `bash -e`; every failure below is handled explicitly so
# that it lands in the result file instead of aborting the script.
set +e
set -uo pipefail
unset PLAYWRIGHT_VERCEL_BYPASS_SECRET VERCEL_AUTOMATION_BYPASS_SECRET

GITHUB_WORKSPACE="${GITHUB_WORKSPACE:-$(git rev-parse --show-toplevel)}"
REPO_ROOT="$GITHUB_WORKSPACE"
CANARY_BASE_URL='https://staging.jov.ie'
CANARY_TEST_PRICE="${STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY:-}"
WALK_STEPS="${WALK_STEPS:-surface,claim-checkout}"
WALK_EXPECTED_SHA="${WALK_EXPECTED_SHA:-}"
TMP_DIR="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"

state=passed
failing_step=''
observed_sha=''
completed_steps=()
unavailable_reason=''

write_result() {
  [ -n "${WALK_RESULT_FILE:-}" ] || return 0
  local steps_json
  steps_json="$(printf '%s\n' "${completed_steps[@]:-}" | jq -R . | jq -s 'map(select(. != ""))')"
  jq -n \
    --arg state "$state" \
    --arg failingStep "$failing_step" \
    --arg expectedSha "$WALK_EXPECTED_SHA" \
    --arg observedSha "$observed_sha" \
    --arg observedDeploymentId "${PROD_CERT_DEPLOYMENT_ID:-}" \
    --arg unavailableReason "$unavailable_reason" \
    --argjson steps "$steps_json" \
    '{schema: "jovie.golden-path-walk/v1", state: $state, failingStep: $failingStep,
      expectedSha: $expectedSha, observedSha: $observedSha, observedDeploymentId: $observedDeploymentId, steps: $steps, unavailableReason: $unavailableReason}' \
    > "$WALK_RESULT_FILE"
}

finish() {
  write_result
  case "$state" in
    unavailable) echo "::warning::Golden Path qualification unavailable at '$failing_step' ($unavailable_reason)."; exit 0 ;;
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

unavailable() {
  state=unavailable
  failing_step="$1"
  unavailable_reason="$2"
  if alias_moved_on; then state=superseded; fi
  finish
}

# Post-deploy canary: a landed build that predates the spec has no walk to run.
if [ "${WALK_SKIP_IF_SPEC_MISSING:-}" = true ] &&
  [ ! -f "$REPO_ROOT/apps/web/tests/e2e/canary-claim-checkout.spec.ts" ]; then
  echo "::notice::Landed build predates canary-claim-checkout.spec.ts; JOV-9826 walk skipped for it."
  exit 0
fi

wants() { [[ ",$WALK_STEPS," == *",$1,"* ]]; }

# Reject unsafe provider custody before any unfinished journey can report.
if wants claim-checkout && [ -n "${STRIPE_SECRET_KEY:-}" ] && [[ "$STRIPE_SECRET_KEY" != sk_test_* ]]; then
  echo "::error::Paid canary received a non-TEST Stripe secret key."
  fail stripe-custody
fi


read_staging_sha() {
  CANARY_BASE_URL="$CANARY_BASE_URL" node -e '
    (async () => {
      const res = await fetch(`${process.env.CANARY_BASE_URL}/api/health/build-info`, {
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      });
      if (res.status !== 200 || res.redirected) process.exit(1);
      const build = await res.json();
      const sha = build.commitSha || "";
      if (typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha)) process.exit(1);
      if (process.env.WALK_EXPECTED_SHA) {
        if (build.environment !== "preview" || typeof build.deploymentId !== "string" ||
            !/^dpl_[A-Za-z0-9]+$/.test(build.deploymentId)) process.exit(78);
        if (sha === process.env.WALK_EXPECTED_SHA &&
            build.deploymentId !== process.env.PROD_CERT_DEPLOYMENT_ID) process.exit(78);
      }
      process.stdout.write(sha);
    })().catch(() => process.exit(1));
  '
}

# True (0) when the alias demonstrably moved to another commit. An unreadable
# build-info is not "moved": the caller keeps the failure it already has.
alias_moved_on() {
  [ -n "$WALK_EXPECTED_SHA" ] || return 1
  local now status
  now="$(read_staging_sha)"
  status=$?
  [ "$status" -ne 78 ] || fail runtime-binding
  if [ "$status" -ne 0 ]; then
    [ "${1:-}" != required ] || fail runtime-binding
    return 1
  fi
  observed_sha="$now"
  [ "$now" != "$WALK_EXPECTED_SHA" ]
}

# --- surface ---------------------------------------------------------------
if wants surface; then
  probed_sha="$(
    cd "$REPO_ROOT" || exit 1
    CANARY_BASE_URL="$CANARY_BASE_URL" CANARY_TEST_PRICE="$CANARY_TEST_PRICE" node --input-type=module - <<'NODE'
import { resolveCurrentProPriceId } from './apps/web/lib/stripe/price-id-mapping.ts';
import { readOffer } from './scripts/stripe-test-offer-price.mjs';

const host = process.env.CANARY_BASE_URL.replace(/\/$/, '');
const price = resolveCurrentProPriceId(process.env.CANARY_TEST_PRICE);
if (!price) throw new Error('Stripe test price is missing from Preview – jovie configuration.');
const get = async (path) => {
  const identity = path === '/api/health/build-info';
  const res = await fetch(`${host}${path}`, {
    signal: AbortSignal.timeout(30_000),
    ...(identity ? { redirect: 'manual', cache: 'no-store' } : {}),
  });
  if (identity && (res.status !== 200 || res.redirected)) throw new Error(`Staging identity HTTP ${res.status}`);
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}`);
  return res;
};
if (process.env.WALK_EXPECTED_SHA) {
  if (!/^[0-9a-f]{40}$/.test(process.env.WALK_EXPECTED_SHA) ||
      !/^dpl_[A-Za-z0-9]+$/.test(process.env.PROD_CERT_DEPLOYMENT_ID ?? '')) {
    throw new Error('Canary surface has no exact preview deployment to start on.');
  }
  // The staging address moved to this build moments ago, and one Vercel region
  // can still answer with the build before it. Wait for the exact build, never
  // for a similar one; a surface that stays on another build still fails.
  for (let left = 12; ; left -= 1) {
    const before = await (await get('/api/health/build-info')).json();
    if (before.commitSha === process.env.WALK_EXPECTED_SHA && before.deploymentId === process.env.PROD_CERT_DEPLOYMENT_ID && before.environment === 'preview') break;
    if (left <= 0) throw new Error('Canary surface did not start on the exact preview deployment.');
    await new Promise((resolve) => setTimeout(resolve, Number(process.env.WALK_IDENTITY_WAIT_MS ?? 5_000)));
  }
}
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
const { amount } = readOffer();
const candidates = Array.isArray(options?.pricingOptions)
  ? options.pricingOptions.filter(option => option?.priceId === price ||
      (option?.plan === 'pro' && option.interval === 'month'))
  : [];
const [offer] = candidates;
if (candidates.length !== 1 || offer.priceId !== price || offer.plan !== 'pro' ||
    offer.amount !== amount || offer.currency !== 'usd' || offer.interval !== 'month') {
  console.error(
    '::error::Canary TEST surface needs exactly one matching monthly Pro TEST price; refusing paid walk.'
  );
  process.exit(1);
}
const bi = await (await get('/api/health/build-info')).json();
if (process.env.WALK_EXPECTED_SHA && (bi.deploymentId !== process.env.PROD_CERT_DEPLOYMENT_ID || bi.environment !== 'preview')) {
  console.error('::error::Canary surface does not belong to the exact preview deployment.');
  process.exit(1);
}
const sha = bi.commitSha || '';
if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) {
  console.error('::error::Canary TEST surface build-info missing commitSha.');
  process.exit(1);
}
console.error(
  `canary_test_surface_ok origin=${host} sha=${sha} env=${bi.environment}`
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
  local prior_stage
  prior_stage="$(cat "$TMP_DIR/safe-playwright-producer/current" 2>/dev/null || true)"
  step_unavailable_reason=''
  (
    cd "$REPO_ROOT/apps/web" || exit 1
    PLAYWRIGHT_JSON_OUTPUT_FILE="$report" PLAYWRIGHT_JSON_OUTPUT_NAME="$report" \
      "$@"
  )
  local status=$?
  [ "$status" -ne 78 ] || fail runtime-binding
  # Keep artifact/secret safety blocking even before journey commissioning.
  if [ -e "$TMP_DIR/safe-playwright-producer/blocked" ] || [ -e "$TMP_DIR/safe-playwright-producer/pending" ]; then
    fail artifact-security
  fi
  if [ -n "$WALK_EXPECTED_SHA" ]; then
    local current_stage
    current_stage="$(cat "$TMP_DIR/safe-playwright-producer/current" 2>/dev/null || true)"
    if [ -z "$current_stage" ] || [ "$current_stage" = "$prior_stage" ] || [ ! -s "$report" ]; then
      step_unavailable_reason=browser-or-fixture-did-not-report
      return 1
    fi
    if ! node -e '
      const r = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
      const s = r.stats ?? {};
      const executed = Number(s.expected || 0) + Number(s.unexpected || 0) + Number(s.flaky || 0);
      process.exit(executed > 0 && !(r.errors?.length) && !s.skipped ? 0 : 1);
    ' "$report"; then
      step_unavailable_reason=browser-report-incomplete
      return 1
    fi
  fi
  if [ "$status" -ne 0 ]; then
    if [ -n "$WALK_EXPECTED_SHA" ] && ! node -e 'const s = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).stats ?? {}; process.exit(s.unexpected > 0 ? 0 : 1)' "$report"; then
      step_unavailable_reason=fixture-or-cleanup-failed
    fi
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
    [ -z "$step_unavailable_reason" ] || unavailable signup-shell "$step_unavailable_reason"
    fail signup-shell
  fi
  completed_steps+=(signup-shell)
fi

# --- claim-checkout --------------------------------------------------------
if wants claim-checkout; then
  if [ -n "$WALK_EXPECTED_SHA" ] && [ "${WALK_PASSAGE_CUSTODY:-ready}" != ready ]; then
    unavailable claim-checkout canary-passage-unavailable
  fi
  # A skipped Stripe TEST custody must be loud here, never a green soft-skip.
  if [ -n "$WALK_EXPECTED_SHA" ] && { [ -z "${STRIPE_SECRET_KEY:-}" ] || [ -z "${STRIPE_WEBHOOK_SECRET:-}" ]; }; then
    echo "::error::Stripe TEST custody (STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET) is missing in this environment."
    unavailable claim-checkout stripe-test-custody-missing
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
    unavailable claim-checkout staging-test-custody-missing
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
        STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY="$CANARY_TEST_PRICE" \
        node --import tsx "$GITHUB_WORKSPACE/apps/web/scripts/run-staging-canary.ts" -- \
          node "$GITHUB_WORKSPACE/.github/scripts/guard-playwright-artifacts.mjs" --run -- \
            pnpm exec playwright test tests/e2e/canary-claim-checkout.spec.ts --project=chromium --no-deps --reporter=line,json --workers=1
  if [ $? -ne 0 ]; then
    if alias_moved_on; then state=superseded; finish; fi
    [ -z "$step_unavailable_reason" ] || unavailable claim-checkout "$step_unavailable_reason"
    fail claim-checkout
  fi
  completed_steps+=(claim-checkout)
fi

# The alias must still serve the candidate after the walk: a pass observed
# across two builds proves neither.
if alias_moved_on required; then
  state=superseded
fi
finish
