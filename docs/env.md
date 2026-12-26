# Environment Variables

This document describes the environment variables used in the Jovie application.

## Guardrail: keep real secrets out of git

- **Never commit real credentials** to `.env.local` or any `env-backup/.env.*` files.
- Use `.env.example` as a **redacted template** and share live values via Vercel, 1Password, or your team’s secret manager.
- If you need to onboard locally, copy `.env.example` to `.env.local` and replace placeholders on your machine only.

## Database Configuration

### `DATABASE_URL`

Connection string for the PostgreSQL database. This can be either a standard PostgreSQL connection string or a Neon serverless connection string.

- **Format for standard PostgreSQL**: `postgresql://username:password@hostname:port/database`
- **Format for Neon serverless**: `postgresql+neon://username:password@hostname/database`

During the transition phase, this will point to the existing Supabase PostgreSQL database. In the future, it will be updated to point to Neon.

**Example:**

```
# For Supabase
DATABASE_URL=<standard-postgres-connection-string>

# For Neon (future)
DATABASE_URL=<neon-postgres-connection-string>
```

## Supabase Configuration

### `NEXT_PUBLIC_SUPABASE_URL`

The URL of your Supabase project.

**Example:** `https://your-project-id.supabase.co`

### `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY` or `NEXT_PUBLIC_SUPABASE_ANON_KEY`

The public/anon key for your Supabase project. This is used for client-side access.

## Better Auth

### `BETTER_AUTH_SECRET`

Server secret for Better Auth sessions. Required on preview/production. Must be
at least 32 characters.

### `BETTER_AUTH_URL` / `NEXT_PUBLIC_BETTER_AUTH_URL`

Public origin of the auth server. Production allows the `jov.ie` and `www.jov.ie`
hosts. The staging release runs as a Vercel preview and allows only
`staging.jov.ie`. It identifies staging by the public app URL or by the
release's runtime `NEXT_PUBLIC_PROFILE_HOSTNAME`. Other previews allow only their
exact Vercel deployment or branch hostname. When both auth URLs are set, their
hostnames must match.

### `NEXT_PUBLIC_AUTH_MOCK`

Local/E2E only. Set to `1` to render signed-out defaults without a live session
subscribe. Playwright still accepts the retired `NEXT_PUBLIC_CLERK_MOCK=1`
alias for one release.

### OAuth provider buttons — no env enablement flags

Do **not** add `NEXT_PUBLIC_*_OAUTH_*_ENABLED` (or similar) to control which
OAuth buttons render on sign-in. Provider enablement is a hardcoded allowlist
in `apps/web/lib/auth/oauth-providers.ts`. See
`docs/auth/next-public-oauth-flags.md` (JOV-2131).

## Application Configuration

### `NEXT_PUBLIC_APP_URL`

The public URL of your application.

**Default:** `https://jov.ie`

### `IOS_TESTFLIGHT_PUBLIC_LINK`

Optional internal TestFlight install URL used by authenticated iOS download
surfaces. Leave unset to keep iOS visible but not directly installable from web
UI.

## AI Gateway

### `AI_GATEWAY_API_KEY`

Server-side API key for Vercel AI Gateway chat completions. On Vercel
(production and preview) this is **not required**: `@ai-sdk/gateway`
authenticates via OIDC (`VERCEL_OIDC_TOKEN` is auto-injected at runtime).
Local development and CI keep using the static key via Doppler.

Album art image generation uses this same Gateway auth. It does not read
`XAI_API_KEY`. On Vercel, leave `AI_GATEWAY_API_KEY` unset and let OIDC cover
the call. The model id is `ALBUM_ART_GATEWAY_IMAGE_MODEL` in
`apps/web/lib/constants/ai-models.ts` (`spacexai/grok-imagine-image`).

### `ALBUM_ART_IMAGE_MODEL`

Optional override for the album-art Gateway model. Set a `provider/model` id
only when swapping models without a code change. Bare ids (the old direct-xAI
slug `grok-imagine-image`) are ignored. Unset in production unless you intend
to override the constant.

### `FX_AI_GATEWAY_API_KEY`

Dedicated GitHub Actions repository secret for the draft Rolling CI Dispatch FX
canary. It is separate from the shared `AI_GATEWAY_API_KEY` and is available only
to the hosted FX model step. The key is named `jovie-fx-ci-canary-2026-09-23` in
Vercel team `jovie`; its owner is Jovie CI remediation. On 2026-09-23, the
nonrenewing $10 soft spend cap, 50/75/100% alerts, and expiry at
2026-09-30T13:51:49Z were read back from Vercel. The key value belongs only in
GitHub Actions secrets. Vercel may complete a request that crosses the cap.

Provisioning this secret does not activate model work. Both repository
variables `FX_HOSTED_REMEDIATION_ENABLED=true` and
`FX_HOSTED_REMEDIATION_CANARY_PR=<one PR number>` are required; leave them unset
until the draft workflow lands and the exclusive canary handoff is verified.

## Vercel Blob

### `BLOB_READ_WRITE_TOKEN`

Static read-write token for Vercel Blob. On Vercel (production and preview)
this is **not required**: server-side Blob calls authenticate via OIDC
(`VERCEL_OIDC_TOKEN` is auto-injected at runtime). Local development and CI
keep using the static token via Doppler.

### `BLOB_STORE_ID`

Vercel Blob store ID. Required on Vercel for OIDC-authenticated Blob access
(the SDK resolves the store from it when no static token is present). Set as a
project env var on the Vercel project.

### `BLOB_WEBHOOK_PUBLIC_KEY`

Public key used by `handleUploadPresigned` (client-upload token routes) to
verify Blob upload-completed webhook signatures. Required on any environment
serving the presigned upload routes; provisioned as a project env var.

### `HELICONE_GATEWAY_BASE_URL`

Optional override for the Vercel AI Gateway base URL. Set this to your Helicone
proxy endpoint (for example, a Cloudflare Worker deployed in front of
`https://vercel.helicone.ai/v1/ai`) to enable cost tracking, rate limiting, and
request observability without changing model call sites.

When unset, Jovie talks to Vercel AI Gateway directly.

### `HELICONE_API_KEY`

Helicone API key sent as the `Helicone-Auth` header when
`HELICONE_GATEWAY_BASE_URL` is configured. Required for Helicone logging when
the proxy is enabled.

### `WORKERS_AI_TOKEN`

Bearer for the `jovie-workers-ai` relay Worker (`infra/workers-ai-relay`), the
second model provider. Workers AI is not covered by Cloudflare Startup credits
since 2026-12-01, so it bills the account's payment method; AI Gateway is
excluded too ([program terms](https://www.cloudflare.com/forstartups/)). Background calls
go there first and the Vercel AI Gateway is the fallback; chat
stays Gateway-first and fails over to Workers AI when Gateway credits run out
(`apps/web/lib/ai/routing.json`). When unset, Jovie is Gateway-only. The relay
uses the Workers AI binding, so no Cloudflare API token is needed.

### `WORKERS_AI_BASE_URL`

Optional override for the relay base URL (defaults to
`https://jovie-workers-ai.tim-fd8.workers.dev/v1`). Use it for a staging relay.

## Studio Takes Storage (Cloudflare R2)

Studio takes are private recordings, so they live in their own Cloudflare R2
bucket, never in Vercel Blob. Production and staging each have a bucket and a
key that reaches only that bucket. While any of these is missing, saving a take
is refused with `take-storage-not-configured` and the takes list is empty.
Set them on the Vercel project (Production, and Preview for staging).

### `TELEPROMPTER_R2_ENDPOINT`

`https://<account ID>.r2.cloudflarestorage.com`. The page security policy
allows this host for take uploads and playback.

### `TELEPROMPTER_R2_BUCKET`

Bucket name: `jovie-takes-prod` or `jovie-takes-staging`. The bucket must stay
private: no `r2.dev` address and no custom domain.

### `TELEPROMPTER_R2_ACCESS_KEY_ID` and `TELEPROMPTER_R2_SECRET_ACCESS_KEY`

Account API token limited to Object Read & Write on that one bucket. Mark both
Sensitive.

## Eve Core-Chat Shadow Bridge

The Eve bridge is disabled by default. When enabled in `shadow` mode, the
canonical `executeChatTurn` path sends a bounded, read-only observation to the
isolated Node 24 Eve pilot and keeps Jovie's existing `streamText` response as
the authoritative path. It does not send the system prompt, user id, provider
credentials, or Jovie tool implementations.

### `EVE_CORE_CHAT_MODE`

Set to `shadow` to invoke Eve. Leave unset or set to `off` to skip the network
call. Any Eve transport, auth, or protocol failure falls back to the existing
Jovie stream.

### `EVE_CORE_CHAT_URL`

Absolute URL for the Eve pilot host. Local loopback hosts may use Eve's local
development auth. Non-loopback hosts must use HTTPS and require
`EVE_CORE_CHAT_AUTH_TOKEN` or the pilot's configured Vercel OIDC caller.

### `EVE_CORE_CHAT_AUTH_TOKEN`

Optional server-only bearer token for the Eve route. Keep it in the deployment
secret manager, never in git or request bodies.

## Eve Telegram fallback (Ovie)

Telegram is a Tim-only fallback to the same Ovie Eve identity when Jovie
cannot carry the request. Use a dedicated bot. Do not reuse
`HERMES_TELEGRAM_BOT_TOKEN`. Do not use Vercel Connect.

### `TELEGRAM_BOT_TOKEN`

Eve Telegram Bot API token. Required for webhook replies.

### `TELEGRAM_WEBHOOK_SECRET_TOKEN`

Must match the `secret_token` passed to Telegram `setWebhook`. Eve checks
`X-Telegram-Bot-Api-Secret-Token` before trusting an update.

### `OVIE_TELEGRAM_ALLOWED_USER_IDS`

Comma- or whitespace-separated Telegram user ids that may talk to Ovie.
Empty or unset fails closed (every update is dropped).

### `OVIE_TELEGRAM_BOT_USERNAME`

Bot username without `@`. Optional for private-chat-only admission.

## Eve iMessage fallback (Ovie, portable Photon)

iMessage is an Ovie channel. Jovie-on-iMessage is later. Use portable
Photon credentials, not Vercel Connect.

### `IMESSAGE_PROJECT_ID`

Photon project id.

### `IMESSAGE_PROJECT_SECRET`

Photon project secret.

### `IMESSAGE_WEBHOOK_SECRET`

Photon webhook signing secret. Must match the registered webhook.

### `OVIE_IMESSAGE_ALLOWED_SENDERS`

Comma- or whitespace-separated phone numbers / handles. Empty fails closed.

## Private Ovie MCP (ChatGPT)

`/api/ovie/mcp` Streamable HTTP. OAuth at `/api/ovie/oauth`. Mac lander: `GET /api/ovie/pending` + `POST /api/ovie/landed` with founder session or lander bearer. See `docs/OVIE_MCP.md`.

## Feature Flags (Statsig)

### `STATSIG_SERVER_SECRET`

Server-side Statsig secret used by `apps/web/lib/flags/statsig.ts`.
Feature gates and experiments remain disabled and fall back to safe defaults
when this is missing. The app does not currently load a Statsig browser SDK, so
no public Statsig client key is required.

## Stripe Billing

### `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`

The publishable key for Stripe.

### `STRIPE_SECRET_KEY`

The secret key for Stripe.

### `STRIPE_WEBHOOK_SECRET`

The webhook secret for Stripe.

### `STRIPE_WEBHOOK_SECRET_MERCH`

Webhook secret for the dedicated Stripe merch webhook at
`/api/webhooks/stripe-merch`. Used for one-time merch Checkout completion and
refund events; separate from subscription and tip webhook secrets.

### `STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY`

Required for new Jovie Pro checkout. It names a distinct, active Stripe recurring
price ID (`price_...`) in the same Stripe account and mode as `STRIPE_SECRET_KEY`.
The amount and the metadata a test price must carry are owned by
`lib/config/plan-prices.ts` and `lib/stripe/test-price-contract.ts`.

A price change does not need a new value here. The deploy that changes
`plan-prices.ts` also adds the retired ID and its successor to
`SUPERSEDED_PRO_PRICE_IDS` in `lib/stripe/price-id-mapping.ts`, so the shown and
the charged price move, and roll back, in one deploy.
`scripts/stripe-test-offer-price.mjs` creates the test price in CI. Never archive
the old price or change existing subscribers' prices; retired prices are mapped
in `lib/stripe/legacy-prices.ts`. Free profile and audience
capture remain free; Enterprise contact sales goes to `support@jov.ie`.

Provision the value through the supported Doppler/deployment environment path
and redeploy so the server rebuilds its checkout price mappings. Startup checks
verify presence, not the price's actual Stripe amount, currency, or active status.
Verify those in Stripe and exercise checkout on the deployed build separately;
a passing unit test or startup check is not live billing proof.

Golden Path reads this name as a GitHub Actions secret on `JovieInc/Jovie`
(`environment: Preview – jovie` in `.github/workflows/golden-path.yml`). The same name
is also a Vercel env var on project `jovie`. The money-path assertion does not
read the Vercel value. Job `ci-golden-path` sets
`FEATURE_STRIPE_TEST_PRICE_CONFIGURED=true` because that secret is the active
test-mode USD 1200 cents/month price. The code default stays off, so any other
caller that sees a price outside the contract names the GitHub secret and
still rejects the price. The contract check stays in force either way. Claim
checkout dogfood reads the same test secret. Price-ID changes must cite the
checkout price reconciliation output in the PR so reviewers can verify the
configured IDs resolve in the expected Stripe test account.

### `VISIBILITY_AUDIT_PAYMENT_LINK_URL`

Optional public Stripe Payment Link (`https://buy.stripe.com/...`) for the
one-off Digital Footprint & Visibility Audit. The price is $199, a one-time
purchase separate from the monthly Jovie Pro subscription. This is not a secret and it is
not a Stripe price or product ID — do not create Stripe objects for it in app
code.

The pricing-page CTA stays hidden unless this value is a `buy.stripe.com`
Payment Link **and** the `VISIBILITY_AUDIT_OFFER` flag is on. The flag defaults
off. Leave the variable unset until the Payment Link exists.

### Legacy Pro price IDs

`STRIPE_PRICE_PRO_MONTHLY` retains the old $39 monthly subscription mapping.
`STRIPE_PRICE_PRO_ANNUAL` (or `STRIPE_PRICE_PRO_YEARLY`) retains the existing
$375 annual mapping. They resolve existing subscriptions/webhooks and are not
eligible for new checkout. Setting them does not replace the required Artist
Visibility price configuration.

## Cloudinary Configuration

### `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`

The cloud name for Cloudinary.

### `CLOUDINARY_API_KEY`

The API key for Cloudinary.

### `CLOUDINARY_API_SECRET`

The API secret for Cloudinary.

### `CLOUDINARY_UPLOAD_FOLDER`

The folder to upload files to in Cloudinary.

### `CLOUDINARY_UPLOAD_PRESET`

The upload preset for Cloudinary.

## Printful Merch Fulfillment

### `PRINTFUL_API_KEY`

Server-side Printful API key used for catalog, mockup, and order fulfillment
requests. Required only when the `merch_mvp` gate is enabled and paid merch
orders should be submitted to Printful.

### `PRINTFUL_API_BASE_URL`

Optional override for the Printful API base URL. Defaults to
`https://api.printful.com`.

### `PRINTFUL_STORE_ID`

Optional Printful store id passed as `X-PF-Store-Id` for accounts that require
store-scoped requests.

### `PRINTFUL_WEBHOOK_SECRET`

Secret used to verify `x-pf-webhook-signature` on `/api/webhooks/printful`.

### `FIRST_SALE_TEXT_LIVE`

Artist first-sale SMS live switch. Unset or `false` is dry-run: the first paid
merch order is still claimed, but Twilio is not called. Set to `true` only
after artist phone coverage is ready. Actual provider POSTs still require
`OUTBOUND_SMS_ENABLED`.

## Spotify Integration

### `SPOTIFY_CLIENT_ID`

The client ID for Spotify API.

### `SPOTIFY_CLIENT_SECRET`

The client secret for Spotify API.

## Langfuse LLM Tracing (Langfuse Cloud)

Server-side chat-turn tracing via the Langfuse SDK. Disabled in CI, test, and
local dev unless explicitly opted in.

### `LANGFUSE_SECRET_KEY`

Langfuse project secret key (server-only). Get from Langfuse Cloud → Project
Settings → API Keys.

### `LANGFUSE_PUBLIC_KEY`

Langfuse project public key (server-only ingestion).

### `LANGFUSE_BASE_URL`

Optional Langfuse API host. Defaults to `https://cloud.langfuse.com`.

### `JOVIE_ENABLE_LANGFUSE`

Set to `1` to export Langfuse traces during local development. Production and
preview enable export automatically when both Langfuse keys are configured.

## Feature Flags

### `NEXT_PUBLIC_FEATURE_TIPS`

Enable or disable the tips feature.

**Example:** `true`
