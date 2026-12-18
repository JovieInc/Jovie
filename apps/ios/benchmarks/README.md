# Swift simulator edit-loop benchmark

[JOV-16475](https://linear.app/jovie/issue/JOV-16475/benchmark-a-sub-3-second-swift-simulator-edit-loop)

## Before running

Confirm the current native runner owner, active leases, and a window with enough
CPU, memory, and disk headroom through the existing native operator. Record that
receipt before launching any build. The repository's iOS CI workflow identifies
the native build lane, but ownership and headroom are live checks. This protocol
has no Mac measurements yet.

Use one Mac, Xcode build, simulator UDID and runtime, and Jovie base commit.
Record those identities plus the host load and capture cadence. Give each method
its own disposable worktree, DerivedData, receipt directory, and logs. Run
serially. Save the initial build command and effective settings for each method.
Keep all probe edits and any hot-reload tool outside the shipping branch and CI.

## QR card pilot

Use `Jovie/Features/Dashboard/QRCodeCardView.swift`. Its nil-payload branch
displays "QR unavailable". Change only that literal to a unique short token for
each sample. For Preview, add a temporary `#Preview` in the scratch worktree
with `QRCodeCardView(payload: nil).frame(width: 240).preferredColorScheme(.dark)`.
Use Xcode's live simulator preview on the selected device. For the app arms,
build Debug for that UDID via the existing iOS build runner, then install and
launch its product with `xcrun simctl` and `-ui-testing-qr-unavailable`. This
fixture provides a synthetic ready profile. Bring the QR card into view and
record a visible state that can be checked after an edit, such as the
dashboard's scroll position. For Preview, record the live preview host PID and
its state with the same evidence standard.

1. Measure stock Xcode Preview first, then the standard incremental app loop
   (save, build, install, relaunch, visible card). Keep DerivedData between
   saves within each series. Record any expected PID or state reset in the
   baseline.
2. If Preview does not meet the latency and correctness goals, test one pinned
   simulator-only hot-reload mechanism. Record its exact revision and setup.
   InjectionLite is an optional reference. Verify the active developer tools
   and simulator target before running it. Use the same fixture and edits.
3. For each arm, measure cold start from the first build or Preview activation
   with fresh DerivedData, first save with the card already rendered, and 20
   successive warm saves. Start the save timer when the changed file is written.
   Stop at the first frame or accessibility observation containing that exact
   token. Use one monotonic clock per series, with capture uncertainty recorded.
   Keep screenshots and timing traces. Record timeouts and failures alongside
   the receipts. A failed series stays incomplete and must be reported in full.

## Receipt and summary

Write one JSON receipt per method. The top level contains `method` (`preview`,
`incremental`, or `hot-reload`), `environment` (string fields `mac`, `xcode`,
`udid`, `runtime`, `baseSha`, `worktree`), and `samples` in capture order.
Each sample contains:

- `phase` (`cold`, `first-save`, or `warm`), and `sourceSha256` of the exact
  checked source bytes (`shasum -a 256` on macOS).
- `marker`, `observedMarker`, and `evidence`, a relative path or reference to
  the screenshot or AX trace. Include the cold marker in the initial source.
- `startMs` and `visibleMs` from the same monotonic timebase, positive integer
  `pid` of the rendering process, and a repeatable `state` observation.

From the repo root, run:

```sh
node apps/ios/benchmarks/simulator-edit-loop.mjs /path/to/receipt.json
node --test apps/ios/benchmarks/simulator-edit-loop.test.mjs
```

The analyzer reports nearest-rank warm p50/p95 and checks whether observed
warm PID and state match the first-save observation. To claim the target, require
p50 ≤ 1,500 ms and p95 ≤ 3,000 ms with correct frames, stable warm PID and
state, and passing controls. Review the underlying artifacts because the
analyzer checks receipt consistency only.

## Correctness controls and decision

- After a good frame, introduce a compile error. Verify rejection in logs and
  that any retained running surface still shows the last good token. Fix the
  error and verify the next token.
- Change the view structure, such as a stored property used by the view.
  Verify the hot-reload path rejects the edit or routes to a full rebuild.
  Record the rebuild and the correct new frame separately.
- Prepare a second worktree with a distinct marker, DerivedData, build product,
  receipt path, and logs. Save from the second tree while observing the first.
  The first tree's session must not accept or render the other tree's save.
- Confirm each rendered token maps to one saved hash. Record the scratch diffs
  and check that the proposed change leaves the app project, lockfiles,
  distribution configuration, and workflows untouched.

Ship the benchmark protocol and analyzer now. Re-evaluate after the Mac pilot
has complete evidence. Keep stock Preview if it is equally useful. Proceed to
LYB Home V2 only after a measured improvement with passing controls. Save the
measured timing table, screenshots, and decision with the issue.
