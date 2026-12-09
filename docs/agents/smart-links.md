## Smart links

Link creation returns `/l/{code}` short links from the links service.

## Public share previews

Profile (`/{username}`) and named release (`/{username}/{slug}`) metadata
publish absolute `og:image` and `twitter:image` URLs on the configured public
profile origin. Their same-path `/opengraph-image` handlers still accept older
Next.js hash queries. Keep the handlers out of the Next.js metadata-file
convention: on a dynamic preview, Next can resolve a file-generated URL to the
protected Vercel deployment origin. Route handlers also keep release artwork
out of child and not-found metadata.

`production-release.yml` checks `/tim` and `/tim/sober` after the exact staging
SHA and alias receipt checks, bracketing the anonymous HTTP samples with
build-info reads. It fetches the literal tags (no rebasing, cookies, bypass, or
redirects) and requires the exact staging image paths, image alt metadata and
HTTP 200 PNGs with 1200×630 dimensions. Failure is reported as advisory; the
staging receipt does not roll back the alias.

For wider verification, check the named-release alias redirect and child/404,
the static homepage, about, brand and blog previews, and the release Sounds
page. Read each image URL as published, including the blog's generated route
suffix; do not synthesize a replacement URL from the page path. Fetch without
auth/bypass under an ordinary user agent and Facebook, X, Slack and iMessage
crawler user agents. Record status, redirect chain, final MIME, bytes and
dimensions, time to headers, and image alt, along with exact build identity.
Cropping the returned image is a simulation, not proof of a posted client
preview.

`/l/{code}` is separate: its metadata can use stored HTTPS provider artwork
instead of a Jovie-generated card. Use an existing, verified staging code to
check it live; do not create a code or treat a synthetic redirect or metadata
fixture as a successful staging unfurl. Without that fixture, report live
coverage as unavailable and use the `/l/[code]` and smart-link metadata tests.
