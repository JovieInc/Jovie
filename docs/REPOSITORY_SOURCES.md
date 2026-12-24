# Repository source map

[The source registry](../repository-docs.json) lists entry points, local
manifests and their review instructions, and pinned shared sources. Review
related documentation when a source changes.

CI renders the full map in the Repository documentation shadow job summary.
Run `bash .github/scripts/repository-docs-ratchet.sh` to build it locally.
The registry’s `output` field names the generated file. Don’t commit it.

This is source evidence, not deployment or operational certification.
