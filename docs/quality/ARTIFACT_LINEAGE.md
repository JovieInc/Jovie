# Artifact identity and moving lineage

JOV-7083 uses the existing production marker classifier and release lineage receipts.
An immutable check identifies the exact subject that was built, tested, deployed, or
published. A moving check must prove its relation to that subject. GitHub's compare
direction is **subject...candidate**. Accept identical SHAs or a proven descendant
where the call site allows forward progress. A divergence, rewind, or missing
comparison cannot authorize publication or promotion.

| Pipeline | Exact binding | Moving relation |
| --- | --- | --- |
| Production Controller and marker recovery | Marker SHA, deployment, runtime probes, producing run and attempt, and recovery source attempt | A controller can run at a descendant of the generation it deploys. Marker finalization requires forward ancestry if main has moved. An already verified marker still describes the original generation. |
| Production and staging deployment | CI evidence SHA and staged deployment receipt retain separate exact subjects. Public probes bind the expected deployment and build. | Staging receipts may be rebound only within the controller's bounded release lineage. A later recognized replacement can supersede the old wait. |
| Fleet admission | Review admission, repair attestation, and required checks retain their exact generation scope. | The existing fleet gate can admit a proven ancestor subject while main advances. |
| Screenshot and proof publication | Screenshot artifact names, producer job identity, and screen certification bind the exact capture generation. | Generated publication PRs can advance main. The captured SHA remains the source identity. Publication that targets a mutable surface needs its own freshness check. |
| Changelog and release stamping | Customer publication binds the served marker and build info to the same SHA. A version or changelog commit has its own SHA. | Changelog publication can use an ancestor generation when the controller run head is a proven descendant. |
| Certification and provenance | CI runs, certification packets, and promotion leases identify the exact generation they authorize. | A stale or superseded authorization does not transfer to newer bytes. An applicable successor needs its own evidence. |

[Comparison inventory](../../scripts/lineage-comparisons.tsv) records the existing
moving-head equality expressions matched by the CI guard. New uses declare the
contract on the comparison or immediately before it with
`lineage-semantic: exact-artifact`, `forward-only`, `exact-generation`, or
`supersession-aware`. For a forward or supersession contract, an unequal SHA
requires positive ancestry or qualification evidence in the surrounding control
flow. The guard recognizes source patterns and requires a declaration. Executable
fixtures exercise the decision, including cases with missing or divergent evidence.
