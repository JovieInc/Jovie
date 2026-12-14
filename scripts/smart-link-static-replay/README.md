# Smart Link static delivery fixture replay

Run `node scripts/smart-link-static-replay/replay.mjs` after the normal workspace
install. It binds to loopback on an ephemeral port and uses the public source
fixture from [screen certification](../../apps/web/app/%5Busername%5D/%5Bslug%5D/_lib/screen-cert-fixture.ts)
and the checked-in demo artwork. The reserved fixture represents a released
music link. Its canonical and legacy paths are exercised only on loopback.

Both passes replay the same prebuilt HTML, provider links and artwork through
the same local static server. The Vercel pass models a warm static response.
The current canonical route uses 300-second ISR and performs lookups when it
renders. The current legacy route reads query parameters and can perform
lookups and server analytics. Neither route was executed by this harness.

## Recorded replay

The payload sizes exclude headers and compression. Three simulated browser
views generate seven requests and 5,839 body bytes. Each loads HTML and one
artwork variant, and the legacy entry adds a redirect. Six anonymous requests
generate 4,311 body bytes. They include HTML-only crawler requests, a
redirect-only request and two random misses.

| Route | Requests across both mixes | Body bytes per response |
| --- | ---: | ---: |
| Canonical, including query variants | 6 | 1,431 |
| Revisioned artwork, 240 px | 2 | 334 |
| Revisioned artwork, 480 px | 1 | 878 |
| Legacy redirect | 2 | 0 |
| Unknown path | 2 | 9 |

| Static delivery model | USD per 1,000 browser views | USD per 1M anonymous requests |
| --- | ---: | ---: |
| Vercel IAD1, at public overage rates | 0.00496 | 2.10778 |
| Cloudflare static assets only | 0 | 0 |

Vercel uses [IAD1 rates](https://vercel.com/docs/pricing/regional-pricing/iad1)
of $2 per million CDN requests and $0.15 per GB of Fast Data Transfer. The
Cloudflare model uses [static asset pricing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
with no Workers invocation. A deployment must prove how its misses and
redirects are metered. The estimates exclude fixed plan charges, credits,
publishing costs and optional telemetry. The $20 monthly ceiling includes
the Vercel plan charge.

In one local run, snapshot generation took 23–28 ms and the revoke operation
through five immediate 404 probes took 2–3 ms. Those timings cover local
generation and removal only. Local requests served prebuilt bytes with zero
application, database, resolver, runtime image transform or AI execution.
The replay checks identical HTML and ETags across query variants, a 304 across
UTM variants, a clean no-art revision and 404s for the revoked canonical path,
legacy path and both artwork URLs, including a stale conditional request.
There is no analytics client or collector in the fixture, so its telemetry
request budget is zero.

## Remaining slices

- Compare the same mix against isolated Vercel ISR/static and Cloudflare
  asset deployments. Capture cache, function, DB, resolver, transform and AI
  counters and hosted response bytes, including legacy redirects, misses and
  crawler/unfurl requests. Use an already-public release and check browser,
  provider, metadata and outbound query behavior against the existing page.
- Connect an eligible public snapshot to an existing publish/edit/unpublish
  event. Verify retries and out-of-order revisions, fail closed on private,
  timed or geo-dependent data, and measure end-to-end publication and purge
  across edge and browser caches. Keep scoped auth and payment routes on
  their existing path. Add trusted-intent UTM/click collection with an
  explicit server-side budget and prove drops preserve outbound navigation.
- Reconcile actual bill line items and conversion separately before treating
  the route as an acquisition channel. Keep validation event-driven.

Ship now with the loopback replay. Re-evaluate when the isolated hosted
receipts and account bill are available. Then decide whether the approach can
support free Smart Links within the total monthly ceiling.
