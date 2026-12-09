# Editorial image uploads

Use the marketing upload command to validate an editorial raster image before
writing it to the project's public Vercel Blob store. It supports JPEG, PNG, and
WebP exports up to 2 MiB and 16,777,216 pixels. Store campaign and slot names in
the key, as shown in the command below. Keep the key
and format when replacing the contents.

Save the editorial review alongside the source as `<image>.meta.json`. Include
the following fields.

| Field | Value |
| --- | --- |
| `schema` | `jovie.marketing-image/v1` |
| `kind` | `photo`, `art`, `og`, or `mood-plate` |
| `provenance` | The source and public-use rights for the export |
| `reviewedBy` | The editor who approved the taste, palette, and crop |
| `crop` | The approved export dimensions as `{"width":1200,"height":630}` |
| `sha256` | The hex SHA-256 of the exact approved export, from `sha256sum <image>` |
| `accent` | For mood plates, `ion`, `ultra`, or `pulse` |

Review real photos and artwork against the [marketing art direction](AGENT_GUIDE.md).
The command checks the review, file size, image format, orientation, and crop.
Mood plates also run the existing pixel and accent lint. Generated UI is
rejected. Update the review whenever the image changes.

From the repository root, validate the candidate without credentials.

```sh
pnpm --filter @jovie/web exec node scripts/marketing-media/upload-editorial-image.mjs \
  marketing/editorial/home/hero-photo.webp /absolute/path/to/hero-photo.webp
```

In the environment connected to the intended public store, repeat with
`--upload` to write the image. The SDK uses the existing Vercel OIDC and
`BLOB_STORE_ID` configuration, or the existing local Blob token. The command
prints the URL after a successful write.

The writer sets the Blob cache age to 60 seconds and overwrites the same key.
Serve that URL directly when wiring up the rendering slot so that a separate
Next.js image optimizer cache cannot keep an overwritten image stale. To check
replacement in the target store, prime the public URL, upload a different
approved export to the same key, then fetch the original URL after its cache
window and compare the response's SHA-256 against the new export.
