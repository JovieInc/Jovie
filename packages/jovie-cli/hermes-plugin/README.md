# Jovie plugin for Hermes Agent

Ask Hermes for an artist, track or album and get its public streaming links and
identifiers. The plugin adds one read-only tool, `jovie_resolve_music`, which asks
Jovie's public music resolver. You don't need an account or API key.

## Install

The plugin needs Hermes Agent v1.1.0 or later and uses its beta Python SDK, which
can still change.

```sh
hermes plugins install JovieInc/Jovie/packages/jovie-cli/hermes-plugin --enable
```

Start a new Hermes session after installing.

## Example prompts

- Find the streaming links for ISRC USSM19922508.
- Look up the track Karma Police by Radiohead.
- Which artist is this? Paste a Spotify artist link.

## What you get back

| Answer | Meaning |
| --- | --- |
| `resolved` | Links, with the source of each one, and any identifiers Jovie found. |
| `ambiguous` | A list of candidates. Hermes is told to ask you which one you mean. |
| `no_match` | Jovie found nothing for that input. |
| An error | The lookup failed, for example because of a rate limit or an outage. It does not mean there is no match. |

You can pass a music link, an ISRC, a UPC or a name. A track or album name also needs
the artist's name. Coverage varies by artist and track, so an answer may not include
every streaming service.

## What it sends

Each lookup sends the input, its kind, and the artist name and country code if you gave
them, to `https://jov.ie/api/v1/music/resolve`. Like any web request, it also shows Jovie
your IP address, which the public rate limit uses. See the
[privacy policy](https://jov.ie/legal/privacy).

The plugin has no telemetry. It stores nothing, reads no files or credentials, and runs
no commands or background work.

## Work on the plugin

From a checkout of this repository, with Hermes Agent v1.1.0 or later installed:

```sh
hermes plugins manifest packages/jovie-cli/hermes-plugin --check
hermes plugins validate packages/jovie-cli/hermes-plugin --require-sdk
```

The tests use the SDK's offline test host and never contact Jovie. Run them from a Hermes
Agent source checkout, with the path to this repository in `JOVIE`:

```sh
scripts/run_tests.sh "$JOVIE/packages/jovie-cli/hermes-plugin/tests/test_plugin.py"
```

This directory is licensed under [Apache-2.0](LICENSE), as is `@jovie/cli`.
