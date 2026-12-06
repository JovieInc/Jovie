# Photo swipe evals

Run the offline harness with a private, single-profile verdict export. It
makes a deterministic JSON read for Ovie and the morning brief.

```sh
node scripts/evals/photo-swipe.mjs < private-verdicts.json
(umask 077 && node scripts/evals/photo-swipe.mjs --cases < private-verdicts.json > private-cases.json)
node --test scripts/evals/photo-swipe.test.mjs
```

The input is an object with inclusive `fromDay` and `throughDay` dates
(`YYYY-MM-DD`) and a `batches` array of `{ day, verdicts }` records.
Use the original deck day in the profile's local calendar. Include a record
with an empty verdict array for a batch with zero swipes. An omitted date
means no batch. The export must use one-based rank positions.

Verdicts use the mobile log fields `clientAssetKey`, `decidedAt`, `verdict`,
`viewedOriginal`, `edit`, and `cull`. Use salted SHA-256 asset keys and
timestamp offsets. Filter parameter values can be numbers, booleans, or short
numeric vectors. Project string and image-valued parameters out of the export.
The replay key is the asset key and decision timestamp. A later undo removes
the decision from metrics. A later keep or pass replaces the previous decision.

The numerator is the number of final keeps and the denominator is the number
of final keeps plus passes among ranks 1 through 15. Edit regret counts final
passes after viewing the original over that same denominator. Rates are
`null` when the denominator is zero. The report includes daily and pooled
metrics plus breakdowns by rank, aesthetics, face count, filter set and edit
engine. A filter set is the sorted set of Core Image filter names.

The case export includes each original-view pass event after replay
deduplication, even if a later swipe reverses it. It contains the hashed asset
key, timestamp, verdict and edit parameters. Store it privately. The default
metrics read contains only aggregate data.

The re-evaluation trigger uses 200 final decisions or 14 calendar days
from the first batch, whichever comes first. Use the first batch as the start
of the export window for this decision. Live integration should retain the
candidate labels needed to compare competing top-15 lists on the same held-out
days. Reordering the same 15 decided photos leaves keep-rate@15 unchanged.
