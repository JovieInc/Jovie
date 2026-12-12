# JOV-13062 Vercel Board pilot

**Decision: Drop the pilot from current rollout.** Linear remains the source
for Jovie work state. The offline fixture demonstrates the ordering rule a
Linear projection needs. The pilot has no evidence of a Vercel Board integration
enforcing that rule or improving work visibility for Jovie.

[PR #26031](https://github.com/JovieInc/Jovie/pull/26031) closed unmerged. Its
proposed feed originated in the mesh hub task board, using hub task and
stage IDs. A successful run of that feed would measure mesh mirroring.
Current `main` has no Board projector fed by Linear issue state.

## Offline result

Run `node --test docs/operations/evidence/jov-13062-board-projection.test.mjs`.

- One synthetic Linear issue passed through creation, update, and closure.
  The card kept the same Linear issue ID and reflected each status.
- An older update arrived in a later batch and was then replayed. The
  projection still held one card at the latest Linear status, `Done`. A
  replay of the closure left the stored card intact.
- A Board claim had zero upstream mutations in the fixture. The model
  accepts only Linear snapshots for projection and has no Linear write path.

The fixture uses an in-memory Board stand-in. The result covers event
ordering and directionality in the model. Hosted card identity, restart
behavior, claim permissions, and visibility gains remain unmeasured.

**Ship now.** Record the result and leave the pilot off.

**Re-evaluate when.** A Linear-backed Board adapter can show one card per
issue through replay and restart, and Jovie has a visibility question the
existing Linear views cannot answer.

**Then.** Compare the read-only projection against the Linear view for that
question and make a fresh keep/drop decision.

[Linear issue](https://linear.app/jovie/issue/JOV-13062/vercel-board-pilot)
