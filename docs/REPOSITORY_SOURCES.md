# Repository source map

[The source registry](../repository-docs.json) lists entry points, local
manifests and their review instructions, and pinned shared sources. Review
related documentation when a source changes.

CI renders the full map in the Repository documentation shadow job summary.
Run `bash .github/scripts/repository-docs-ratchet.sh` to build it locally at
`.generated/REPOSITORY_SOURCES.md`. The output is not committed.

This is source evidence, not deployment or operational certification.
