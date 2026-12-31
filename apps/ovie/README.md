# Ovie web boundary — JOV-6026

This is the Next.js deploy boundary for web Ovie, the only Ovie (founder
decision 2026-10-28). The shared shell and operator routes live in `apps/web`.

Ovie reuses Jovie's screens, handlers, data, chat, tokens and `packages/ui`.
`@jovie/web` is a **source** dependency; Ovie never builds Jovie.
`scripts/routes.mjs` generates re-export adapters for an explicit route list.
`public` and `app/workspace.css` reuse assets and shared utilities. Build
caching stays off until shared-source inputs have a complete cache key. CI
must exercise both apps when shared code changes.

## Native Mac meeting notes (JOV-18501)

Bot-free local meeting capture is **not** implemented in this Next.js boundary. The offline Swift pipeline lives in [`apps/macos/MeetingNotes`](../macos/MeetingNotes/README.md) (dual-channel **Me** / **Remote**, SQLite, Markdown/HTML). Dogfood: [`docs/macos/meeting-notes-dogfood.md`](../../docs/macos/meeting-notes-dogfood.md).

## Local commands

Use pinned Node 24.24.0 and pnpm 9.15.9. Build and typecheck sequentially;
both generate route adapters.

```sh
pnpm install --frozen-lockfile
pnpm --filter @jovie/ovie test
pnpm --filter @jovie/ovie typecheck
pnpm --filter @jovie/ovie build
doppler run --project jovie-web --config dev -- pnpm --filter @jovie/ovie dev
```

Dev port: 3105. Tests mock external services. Packaged server:
`apps/ovie/.next/standalone/apps/ovie/server.js`.

## Routes and access

- `/` opens Ovie Home at `/app/ov`; `/app/ov/*` preserves operator deep links
  and queries. `/hud` and `/hud?ovie=mac` land on Home; the Ops dashboard is
  `/app/ov/ops`.
- Protected requests, including APIs, RSC and server actions, validate the
  Better Auth session and admin role; operation-specific authorization and
  MFA still apply. Signin/auth routes grant no operator role.
- The noindex app projects no public artist pages, cron, webhooks or consumer
  controller. Jovie's operator door remains.

## Private browser installation

In Safari, sign in on the existing private Ovie origin and open `/app/ov`.
Use **Add to Dock** on Mac or **Add to Home Screen** with **Open as Web App** on iPhone.
The entry is named Ovie and launches `/app/ov`. Sign in inside the installed
entry if prompted. The manifest scope includes the same-origin sign-in page
so it can return to Ovie Home. The launch entry uses the shared icon assets.

The manifest and its icons are readable without a session. The operator
gate applies to the launch URL and any operational request.

## Deployment and rollback

Use a dedicated Vercel Next.js project rooted at `apps/ovie`, Node 24,
`vercel.json` and workspace-file access. Build only Ovie. Bind a reviewed
private hostname; never reuse Jovie's project, release lease or alias.
Vercel deployment history supplies promotion and rollback.

Set `OVIE_WEB_ORIGIN` and app/auth URLs to the exact private HTTPS origin.
Wildcards, credentials, paths, queries and fragments are rejected. Use only
needed server credentials; register the exact OAuth callback origin when
required. Sessions use Ovie's same-origin Better Auth endpoints.

Retain candidate deployment ID and SHA. Before promotion, verify signed-out
and non-admin refusal, operator access, control API reads, navigation and
queries while blocking Jovie frontend requests. Roll back only Ovie; move
entry links after that receipt. JOV-6026 tracks activation.

An artist frontend outage must not remove deployed Ovie controls. Shared
database, auth, flags and downstream services remain dependencies; the shell
still reads artist profiles. JOV-6023/24/25 own runtime separation and
JOV-6021 owns conversation correctness.

JOV-4806: cached Better Auth sessions lack legacy MFA `has()` proof, so admin
APIs can return 403. Keep that gate. JOV-4806 owns second-factor repair;
company-controls acceptance remains open.

## Review decision

**Compose** Next.js, Better Auth, Turbo/pnpm and Vercel. Vercel supports
[separate monorepo projects](https://vercel.com/academy/production-monorepos/deploy-all-apps);
Next.js requires [server authorization at operations](https://nextjs.org/docs/app/guides/authentication).
Revisit source package placement if imports block independent proof.
