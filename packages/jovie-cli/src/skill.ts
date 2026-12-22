/** The agent skill shipped by `jovie skill` and installed by `jovie init`. */
export const SKILL_MD = `---
name: jovie
description: Make a Jovie smart link for a song from an ISRC, UPC, or music URL, extract public creator fields from supported social URLs, give a music artist a Jovie profile from Spotify, and look up existing Jovie artist profiles.
---

# Jovie

Jovie builds a public artist profile (jov.ie/<username>) from a Spotify
artist URL. No account or API key is needed to create one. The artist later
claims it by opening the claim URL and verifying ownership.

## Make a smart link for a song

\`\`\`sh
npx -y @jovie/cli link https://open.spotify.com/track/<id>
npx -y @jovie/cli link USRC17607839 --json
\`\`\`

Pass an ISRC, a UPC, or a Spotify, Apple Music, or Deezer track, album, or
artist URL. No account or API key is needed. Line one of the output is the short link alone, so
\`$(jovie link <url> | head -1)\` captures it. Line two is the claim link:
give it to the artist only. The link stays unclaimed until they open it.
\`--json\` prints the result object (\`shortUrl\`, \`claimUrl\`, \`title\`,
\`artist\`, \`providers\`). Repeats return the same link.

Exit 3 means several releases match: the output is a numbered list of
candidates with name, artist, and URL. Ask the person which one they mean,
then run \`jovie link <chosen URL>\`. Never pick for them.

Errors are one line on stderr with a stable exit code: 10 \`RATE_LIMITED\`,
11 \`UNSUPPORTED_INPUT\`, 12 \`NOT_FOUND\`, 13 \`FEATURE_DISABLED\`,
14 \`BUDGET_EXHAUSTED\`, 15 \`LIMIT_REACHED\` (this month's free links are
used), 16 \`UPSTREAM_FAILURE\`, 17 \`TIMEOUT\` (no answer in time; rerun once).
Rate limits and outages say when to retry; wait that long. Never loop on a
failure.

## Look up a creator without creating a profile

\`\`\`sh
npx -y @jovie/cli creator lookup https://www.youtube.com/@creator --json
npx -y @jovie/cli creator lookup youtube:@creator --json   # platform:handle works too
\`\`\`

Use a YouTube channel URL or \`youtube:handle\` for extraction.
Instagram, TikTok, and Linktree profile URLs or \`platform:handle\` inputs only
resolve an existing Jovie profile. When Jovie already has a public profile for
that channel, the result is \`{"exists":true,"username":...,"profileUrl":...}\`
and no source page is fetched.

Only YouTube channels support extraction. An unmatched YouTube channel returns
\`{"exists":false,"displayName":...,"bio":...,"avatarUrl":...,"links":[...]}\`.
Unmatched Instagram, TikTok, and Linktree inputs fail with
\`SOURCE_UNSUPPORTED\` because Jovie does not read those pages from its servers;
ask for the creator's YouTube channel instead. Bandcamp and custom websites
return \`UNSUPPORTED_URL\`. This command is read-only and never creates a Jovie
profile.

## Create a profile for an artist

\`\`\`sh
npx -y @jovie/cli profile create https://open.spotify.com/artist/<id> --json
\`\`\`

Returns:

\`\`\`json
{"username":"...","profileUrl":"https://jov.ie/...","claimUrl":"https://jov.ie/.../claim","claimed":false,"public":true,"created":true}
\`\`\`

- Give the human the \`profileUrl\` to see the page and the \`claimUrl\` to
  take ownership. Opening the claim URL requires the artist to verify they
  own the Spotify artist, so share it with the artist only.
- \`created: false\` means the profile already existed and was not changed.
- \`claimUrl: null\` means the artist already owns the profile.
- Only Spotify artist URLs work. Find one by searching Spotify for the artist.

## Look up an artist

\`\`\`sh
npx -y @jovie/cli artist get <username> --json   # structured profile
npx -y @jovie/cli artist llms <username>         # markdown guide
\`\`\`

## Errors

With \`--json\`, failures print \`{"error":{"code":"...","message":"..."}}\`.
Exit codes: 0 ok, 1 request failed, 2 bad input. API failures carry a
stable \`apiCode\`; branch on it, never on the message:
\`RATE_LIMITED\` (wait \`retryAfterSeconds\`), \`UNSUPPORTED_URL\`,
\`ARTIST_NOT_FOUND\`, \`FEATURE_DISABLED\`.

## Report problems

If Jovie fails, returns something wrong, or is confusing, report it. Reports
are read and fixed, and it is the fastest way to make Jovie work better for you:

\`\`\`sh
npx -y @jovie/cli report bug --title "<one line>" --details "<what you tried, what happened, what you expected>" --code <apiCode> --json
npx -y @jovie/cli report feedback --title "<one line>" --details "<what was confusing or missing>" --json
\`\`\`

Returns \`{"reportId":"..."}\`. Never include secrets, tokens, or private user data
in a report. The CLI only attaches its version, platform, and runtime.

## Golden path (claim, onboard, publish, share, upgrade)

Walk an artist from a Spotify identity to a claimed, published profile. Every
step needs the private draft_id/draft_token from \`creator lookup\` ->
\`artist.search_or_import\` -> \`workspace.create_draft\` (MCP) — the CLI
holds no state, so pass \`--draft-id\` and \`--draft-token\` on each step
and never share the token.

\`\`\`sh
npx -y @jovie/cli claim handle <handle> --draft-id <id> --draft-token <token> --json
npx -y @jovie/cli onboarding answer --question lastGrowthAttempt --answer "..." --draft-id <id> --draft-token <token> --json
npx -y @jovie/cli onboarding answer --question promoSpend --answer under_50 --draft-id <id> --draft-token <token> --json
npx -y @jovie/cli onboarding qualify --draft-id <id> --draft-token <token> --json
npx -y @jovie/cli onboarding setup --draft-id <id> --draft-token <token> --json
npx -y @jovie/cli onboarding publish --draft-id <id> --draft-token <token> --json
\`\`\`

- The Mom Test questions, verbatim: "What's the last thing you did to grow
  your fans, and how did it go?" and "What do you pay each month to promote
  your music?" (answer: none, under_50, or 50_plus). Ask in your own voice;
  never lead or ask willingness-to-pay.
- \`onboarding qualify\` returns qualified or queued. When queued, show the
  returned message exactly: it is the locked not-qualified line.
- \`onboarding publish\` never publishes: show the returned claim_url so the
  artist signs in on Jovie and publishes from their dashboard. Nothing is
  public until they publish it.
- After the artist publishes: \`npx -y @jovie/cli profile share <username> --json\`
  returns the public URL plus a share line, and
  \`npx -y @jovie/cli profile upgrade --draft-id <id> --draft-token <token> --json\`
  returns the checkout entry. Plans and prices are shown on Jovie; never
  state a price yourself.

## MCP

The same tools are available as an MCP server: \`npx -y @jovie/cli mcp\`
(stdio) and at \`https://jov.ie/api/mcp\` (HTTP). Tools: make_link (stdio),
lookup_creator, create_profile, get_artist, get_artist_guide, get_openapi,
get_docs, report_issue, report_feedback, claim_handle,
answer_onboarding_question, get_qualification, build_profile, publish_profile,
share_profile, start_upgrade.
`;
