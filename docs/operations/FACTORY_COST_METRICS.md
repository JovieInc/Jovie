# Factory cost metrics (public vs private)

The public Jovie repo carries the **schema**, budgets/caps metadata, and **unit-free ratios**
under `docs/metrics/factory-cost-metrics.json`. Vendor spend snapshots (billed USD, daily
`last7` series, locked ceilings, and absolute usage levels) live in the private
**[JovieInc/Ops](https://github.com/JovieInc/Ops)** checkout at
[jovie-private/metrics/factory-cost-metrics.snapshot.json](https://github.com/JovieInc/Ops/blob/main/jovie-private/metrics/factory-cost-metrics.snapshot.json).

**Owner:** captain=Fleet (refresh and commit snapshots in Ops; never commit spend values
to JovieInc/Jovie).

Runtime merge: `scripts/lib/factory-cost-ratchets.mjs` reads the public file from this
repo and overlays the same snapshot filename under `$JOVIE_PRIVATE_DIR` when present
(lanes hosts and local dev with an Ops checkout). CI without the private file treats USD
spend as a measurement gap; unit-free ratios stay in git.

Test fixture (not product data): `scripts/lib/__tests__/fixtures/jovie-private/metrics/factory-cost-metrics.snapshot.json`.