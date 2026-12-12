# Rollback → controller recovery contract

`rollback-production` never dispatches a workflow. A blocked destination can
produce one immutable `production-rebuild-request-<fingerprint>` artifact
containing `production-rebuild-request.json`. Whether the alias lease flag is
on or off, the trusted rotation veto must first prove the exact Vercel
deployment was created at or after 2026-12-09 21:10 UTC. An unknown creation
time also blocks rollback. The veto files a deduplicated incident and preserves
a rebuild/hold request when blocked; neither rollback path dispatches it.

The `jovie.production-rebuild-request/v1` record contains `action`
(`rebuild` or `hold`), `sourceSha`, `configGeneration`, `projectId`,
`previousDeploymentId`, `failedDeploymentId`, `reason`, and `fingerprint`.
`sourceSha` is the authorized predecessor, not the failed release or the
current main tip. `configGeneration` is the opaque `generation` from a
`mode: ready` repository variable `PRODUCTION_CONFIG_STATE`, not a secret or
a provenance digest.
The previous deployment must carry the matching `meta.jovieConfigGeneration`
before it can be considered for rollback. Missing or unproven evidence holds
traffic changes; an unknown recovery SHA or generation emits `hold`.

TIM-165 ingress is not active here. Before accepting `rebuild`, it must
authenticate the producing controller run/artifact, reconcile existing
canonical ownership and any incident hold, reauthorize the same SHA and current
approved config generation using normal controller policy, and process a
fingerprint only once. The rebuild key is `(schema, projectId, sourceSha,
configGeneration)` encoded as a JSON array and SHA-256 hashed; repeated failure
reasons and deployment IDs do not create new rebuilds. `hold` records are
evidence only, not dispatch inputs.

With the flag on, late ownership-check failures invoke the same lease incident
check used at entry and cannot move traffic. Ambiguous guarded rollback is
reconciled by observation only: no second write or rebuild request is made.
GitHub reruns do not resubmit a guarded rollback.
