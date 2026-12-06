# Doppler Secrets Management Setup

> **Frozen (2026-12-06, JOV-16777):** add no new secrets or calls here. New and rotated secrets go to their native store with `pnpm secret:set`; see [SECRETS.md](SECRETS.md). This page documents the legacy setup until the paydown removes it.

This project uses [Doppler](https://www.doppler.com/) for centralized secrets management across development, staging, and production environments.

## Table of Contents
- [Why Doppler?](#why-doppler)
- [Project Structure](#project-structure)
- [Local Development Setup](#local-development-setup)
- [CI/CD Integration](#cicd-integration)
- [Environment Variables](#environment-variables)
- [Troubleshooting](#troubleshooting)

## Why Doppler?

**Benefits:**
- ✅ Centralized secret management (no more `.env` files in Git)
- ✅ Automatic sync to Vercel, GitHub Actions, and other platforms
- ✅ Audit logging for all secret changes
- ✅ Role-based access control (RBAC)
- ✅ Secret versioning and rollback
- ✅ Development/staging/production environment separation

## Project Structure

**Doppler Project:** `jovie-web`

**Environments/Configs:**
- `dev` - Local development (default)
- `dev_personal` - Personal development overrides
- `stg` - Staging/preview environment
- `prd` - Production environment

## Local Development Setup

### 1. Install Doppler CLI

**macOS (Homebrew):**
```bash
brew install dopplerhq/cli/doppler
```

**Other platforms:**
```bash
curl -Ls --tlsv1.2 --proto "=https" --retry 3 https://cli.doppler.com/install.sh | sh
```

### 2. Authenticate

```bash
doppler login
```

This opens your browser to authenticate with your Doppler account.

### 3. Configure the Project

From the repo root:

```bash
# Set up project and config (one-time)
doppler setup --project jovie-web --config dev

# Verify setup
doppler configure get
```

### 4. Run Commands with Doppler

Doppler is the canonical internal local workflow. The root wrapper commands already pin the correct `jovie-web/dev` scope for common web tasks.

**Development server:**

```bash
pnpm run dev:web:fast
```

**Type checking:**

```bash
doppler run --project jovie-web --config dev -- pnpm typecheck
```

**Tests:**

```bash
pnpm run test:web
```

**Database migrations:**

```bash
pnpm run db:web:migrate
```

**Any command:**

```bash
doppler run --project jovie-web --config dev -- <your-command>
```

## CI/CD Integration

### GitHub Actions

The CI workflow uses Doppler service tokens to inject secrets at runtime.

**Required GitHub Secrets:**
- `DOPPLER_TOKEN_STG` - Service token for `stg` config (preview deploys)
- `DOPPLER_TOKEN_PRD` - Service token for `prd` config (production deploys)

> `DOPPLER_TOKEN_DEV` is NOT required: no workflow references it (audited
> 2026-10-31, JOV-10165/JOV-10166). PR builds resolve secrets at runtime via
> the staging/production service tokens or the synthetic-secrets resolver.

**How to generate service tokens:**

```bash
# For staging
doppler configs tokens create github-actions-stg --project jovie-web --config stg

# For production
doppler configs tokens create github-actions-prd --project jovie-web --config prd
```

Add these tokens to GitHub:
```bash
gh secret set DOPPLER_TOKEN_STG
gh secret set DOPPLER_TOKEN_PRD
```

### Vercel Integration

Doppler syncs secrets to Vercel automatically via the Vercel integration.

**Setup:**
1. Go to <https://dashboard.doppler.com/workplace/[your-workplace]/projects/jovie-web/integrations>
2. Click "Add Integration" → "Vercel"
3. Authorize Doppler to access your Vercel account
4. Map Doppler configs to Vercel environments:
   - `dev` → Vercel Development
   - `stg` → Vercel Preview
   - `prd` → Vercel Production

**Verification:**
```bash
# Check Vercel env vars
vercel env ls
```

All secrets from Doppler should appear with source `doppler`.

## Environment Variables

### Current Variables in Doppler

To see all secrets for your current config:
```bash
doppler secrets
```

To download as `.env` format (for reference):
```bash
doppler secrets download --no-file --format env
```

### Adding New Secrets

**Via CLI:**
```bash
doppler secrets set SECRET_NAME=value --project jovie-web --config dev
```

**Via Dashboard:**
1. Go to <https://dashboard.doppler.com>
2. Select `jovie-web` project
3. Select environment (`dev`, `stg`, or `prd`)
4. Click "Add Secret"

**Best Practices:**
- Add secrets to `dev` first, then copy to `stg` and `prd`
- Use descriptive names (e.g., `STRIPE_SECRET_KEY` not `STRIPE_KEY`)
- Document required secrets in `.env.example`
- Never commit actual secret values to Git

### Production Signup Readiness

Production signup and anonymous onboarding chat are blocked unless these keys are present in `prd`:

```bash
BETTER_AUTH_SECRET
BETTER_AUTH_URL
NEXT_PUBLIC_BETTER_AUTH_URL
DATABASE_URL
SESSION_SECRET
AI_GATEWAY_API_KEY
NEXT_PUBLIC_TURNSTILE_SITE_KEY
TURNSTILE_SECRET_KEY
CLOUDFLARE_API_TOKEN
```

`CLOUDFLARE_API_TOKEN` is optional for runtime but required for Turnstile widget
hostname automation (`scripts/turnstile-config.ts`). See `docs/TURNSTILE_SETUP.md`.

Run the redacted readiness check before promoting production:

```bash
doppler run --project jovie-web --config prd -- \
  pnpm --filter=@jovie/web run check:signup-readiness -- --target=prd
```

The production synthetic workflow reads the GitHub secret names in `docs/SYNTHETIC_MONITORING.md` first. Doppler `prd` is only the fallback when that GitHub value is empty. The OTP mailbox names may be absent. Historical Doppler names for the signup canary:

```bash
E2E_PROD_SIGNUP_EMAIL_BASE
E2E_PROD_SIGNUP_PASSWORD
E2E_PROD_MAILBOX_PROVIDER=gmail # or cloudflare-email-routing
E2E_PROD_MAILBOX_CLIENT_ID
E2E_PROD_MAILBOX_CLIENT_SECRET
E2E_PROD_MAILBOX_REFRESH_TOKEN
E2E_PROD_MAILBOX_QUERY_FROM # optional Gmail query narrowing
```

For the preferred no-inbox Cloudflare Email Routing setup, set:

```bash
E2E_PROD_SIGNUP_EMAIL_BASE=synthetic-signup@<dedicated-e2e-domain>
E2E_PROD_MAILBOX_PROVIDER=cloudflare-email-routing
E2E_PROD_OTP_CHECK_URL=https://<otp-worker-host>/latest
E2E_PROD_OTP_CHECK_TOKEN=<shared bearer token>
```

The Cloudflare worker should receive the catch-all route for the dedicated e2e
domain, store only recent synthetic signup OTP messages for `synthetic-signup+*@...`, and
serve the latest code from `E2E_PROD_OTP_CHECK_URL` only when called with the
bearer token.

### Migrating from .env Files

If you have existing `.env` files, you can import them:

```bash
# Import .env.local to dev config
doppler secrets upload .env.local --project jovie-web --config dev

# Import .env.production to prd config
doppler secrets upload .env.production --project jovie-web --config prd
```

**⚠️ Important:** After migration, delete local `.env.*` files (except `.env.example`).

## Troubleshooting

### "You must provide a token" Error

```bash
# Re-authenticate
doppler login

# Or verify your auth status
doppler configure get
```

### Secrets Not Updating in CI

1. Check that GitHub Secrets contain valid Doppler tokens:
   ```bash
   gh secret list
   ```

2. Verify token permissions in Doppler dashboard

3. Regenerate service token if needed:
   ```bash
   doppler configs tokens create github-actions-dev --project jovie-web --config dev
   ```

### Wrong Secrets Being Used Locally

```bash
# Check current configuration
doppler configure get

# Reset to dev
doppler setup --project jovie-web --config dev

# Or use the repo wrapper command
pnpm run dev:web:fast
```

### Vercel Sync Not Working

1. Check integration status: <https://dashboard.doppler.com/workplace/[your-workplace]/projects/jovie-web/integrations>
2. Verify environment mapping is correct
3. Trigger a manual sync from the Vercel integration page
4. Check Vercel dashboard to confirm secrets are present

## Additional Resources

- [Doppler Documentation](https://docs.doppler.com/)
- [Doppler CLI Reference](https://docs.doppler.com/docs/cli)
- [Doppler GitHub Actions](https://docs.doppler.com/docs/github-actions)
- [Doppler Vercel Integration](https://docs.doppler.com/docs/vercel)

## Support

If you encounter issues:
1. Check this documentation
2. Ask in #engineering Slack channel
3. Contact Doppler support: <https://doppler.com/support>
