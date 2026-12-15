# One turn, one surface

[JOV-9748](https://linear.app/jovie/issue/JOV-9748) · Research proposal · 13 December 2026 · baseline `ea9dbff5120c`

**Turn while working. Rise only when something remains.** The O answers “is Jovie working?” The card answers “what changed?” Never make a user watch the first to get the second. A release list is useful even when nothing grew. The circle → composer → compact voice relationship is canon; this particular choreography and the choice journey are not.

## Evidence ledger

Reviewed 13 December 2026. Undated means the source did not supply a publication date. Applications below are Jovie inferences, not claims by the authors.

| Primary source · date | Direct evidence | Decision and limit |
|---|---|---|
| [Apple Park announcement](https://www.apple.com/newsroom/2017/02/apple-park-opens-to-employees-in-april/) · 22 Feb 2017 | Apple describes Jobs’s creative and collaborative aim, a ring in restored green space, and Ive’s continuity between campus and product design. | Adopt continuity of purpose, not a ring-shaped navigation map. No comparative usability or growth evidence. |
| [Foster + Partners, Apple Park](https://www.fosterandpartners.com/projects/apple-park) · undated project account | Perimeter walks connect communal pods and private work areas; landscape and building form a whole. | Adapt the distinction between circulation and concentration: keep the origin legible but let the reading area rest. Architecture is analogy, not a UI experiment. |
| [Apple HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion) · undated, [documentation data](https://developer.apple.com/tutorials/data/design/human-interface-guidelines/motion.json) | Motion can convey status; let people cancel rather than wait; adapt to accessibility and input. | Adopt interruptibility and independent labels. No prescription for Jovie timings or clockwise direction. |
| [HIG Materials](https://developer.apple.com/design/human-interface-guidelines/materials) · undated | Navigation and controls form a distinct functional layer above content. | Adapt separation with quiet opaque planes and one edge. Reject blur over artwork and stacked glass. |
| [Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/) · WWDC 2025 | Rounded forms nest in device curves; the material responds dynamically to its context. | Relate circle, editing capsule and result through one contour. Do not copy refraction, assume a shader, or transfer native rendering budgets. |
| [Apple technology overview](https://developer.apple.com/documentation/TechnologyOverviews/liquid-glass) · undated | A common material supports hierarchy and consistency across devices. | Adopt shared components with adaptive layout, not a parallel web kit or identical screen dimensions. |
| [Material 3 motion physics](https://m3.material.io/styles/motion/overview/how-it-works) · May 2025; [Compose MotionScheme](https://developer.android.com/reference/kotlin/androidx/compose/material3/MotionScheme) · living API | Spatial and effects specifications are separate, each available at three speeds. | Adapt separation: contour travels, readable type does not stretch. Reject a second spring registry. |

Founder evidence, not external research: the October 28 notes and October 29 `canon/DESIGN.md` describe a cinematic work area, not a wallpaper. Wheels, rolling balls, roundabouts, Earth, eye and infinity suggest continuity, not literal icons. The observed Grok dark grid and changing status support trying a changing label only; no evidence identifies video, shader or implementation. The December 7 direction makes a decision portable, not a new product in each placement.

## Canon change record

Paths below are relative to the repo root unless stated. **Shipped** refers to existing source behavior, not the prototype.

| Current contract | Proposed precise delta and why | Custodian / status |
|---|---|---|
| `canon/DESIGN.md`, `docs/design-system/shell-ia.md`: one canvas, docked composer, compact voice | Add “preserve the turn and input owner across shape changes.” A browser is a wider work surface, never a floating chat launcher. | [Brand](https://linear.app/jovie/issue/JOV-7760) · relationship approved, transition candidate |
| `packages/ui/brand/{JovieO.tsx,jovie-o-geometry.ts,jovie-o-motion.ts,JovieO.stories.tsx}`, `apps/web/components/atoms/LogoLoader.tsx` | Keep idle still, loading and thinking distinct. Use `masterForSize`: below 24 uses 16, then 24, 32, display at 48. No redrawn O, new spinner or forced text master. Suppress [Ask hover](https://linear.app/jovie/issue/JOV-6569) during work, not another competing turn. | [Brand routing](https://linear.app/jovie/issue/JOV-7797) · states shipped; precedence candidate |
| `.claude/rules/motion.md`, design-system `guides/motion.md`, `packages/ui/theme/motion-policy.ts` | Clarify that revealing an already allocated backdrop from a visible mark is functional. Never scale content from zero. Keep keyboard and routine actions instant. No exception for decorative loops or dominant delight; first-use illustration still needs policy evidence. | Brand · candidate clarification, no policy relaxation |
| `DESIGN.md`, design-system `guides/tokens.md` | Say “ZiaWI sets palette intent via `apps/web/design/ziawi-color-sot.json`; `apps/web/styles/design-system.css` emits live values; compiler families start at `apps/web/design/tokens.json`.” `scripts/generate-design-tokens-export.mjs` writes root `design.tokens.json` from CSS, **not vice versa**. Keep Phase 2 inversion pending. Inter UI, Satoshi display. | Design system · current pipeline, wording candidate; no new tokens |
| `apps/web/components/organisms/AppShellFrame.tsx:154–164` says borderless | Supersede only the no-edge clause. One inset lighter edge on `main`, not a divider or new surface level. | [Shell](https://linear.app/jovie/issue/JOV-4744) · direction approved, rendering candidate |
| `docs/design-system/component-ownership.json`, `docs/design-system/pen-bindings.json` | Keep AppShellFrame and DS input owners. No new Pen lock inferred for this study. Use approved route bindings before production parity. | Shell · existing ownership |
| `apps/web/components/shell/ArtworkThumb.tsx`, existing player | Clip crop-safe photos/video to the inside contour. Square covers stay contained, no badges/type over art or faces. Put controls alongside; do not remount playback. | [Media](https://linear.app/jovie/issue/JOV-7240) · retain |
| `apps/web/lib/chat/tool-ui-registry.ts`, `components/jovie/tool-ui.tsx` under web | Add one validated single-choice variant to the registered `proposeNextStep` artifact path, not a renderer selected by model text. Keep locked/unknown status fallback. | [Reuse](https://linear.app/jovie/issue/JOV-6212), [Start](https://linear.app/jovie/issue/JOV-16893) and Chat · candidate |

## Turn contract

Key by conversation and turn ID, not animation phase. The snapshot’s `apps/web/lib/ovie/home/canvas-turns.ts` is absent. Do not recreate it. Follow `apps/web/lib/ovie/ops-card.ts`, `apps/web/components/jovie/tool-ui.tsx` and `ChatOpsDataCard.tsx` for validated `summer.ops-card.v1`; do not treat a decision as an ops card. Allocate pending bounds once; update the same slot, never append a duplicate assistant reply.

| Event | Visible and accessible result | Exit / interruption |
|---|---|---|
| Idle → activation | Still O in dock, named command. Anchor at the optical center, 32 px in the study. On occasional pointer activation reveal backing only, circle radius 16 → capsule half its 56 px height → `--radius-xl` card. | Use `--duration-cinematic` / `--ease-cinematic` (420 ms, .22/1/.36/1), capsule at 45%. No waiting for animation end. Instant if keyboard, frequent or reduced. |
| Listening | Compact voice circle, explicit Listening and Stop. Candidate: only with mic permission, normalized local RMS above calibrated noise floor, clamp 0–1, sample at most 10 Hz, vary adjacent indicator opacity .6–1, never mark size. | Silence returns to steady floor; stop, revoke or hide clears samples. Reduced: steady mic plus label. No stored audio for motion. |
| Thinking / fetching | Thinking orbit 2600 ms for reasoning; loading clockwise 1250 ms plus 1700 ms wind for indeterminate I/O. One live status and Cancel. | Pause hidden/offscreen. After 5 s switch to still Working with Cancel; no fake percentage or restart on resume. Immediate results bypass the loop. |
| Partial → ready | Keep stable bounds and stream validated blocks in order. Add a labeled input when useful; leave the same DOM input mounted. Ready stops rotation; announce once, not per token. | Keep caret, selection, IME, scroll anchor and draft. No autofocus on async delivery. Expand below visible content; do not drag a reader to the bottom. |
| Confirmed success | Use existing success one-shot only on a durable receipt, then rest. Reading a list is not success. | Dedupe by event ID. Reduced: static result and text. |
| Failure | Stop work, local explanation, Retry or Return; keep valid content and choice. | Retry with same logical request. Reduced: no shake. |
| Cancel / retarget / return | Abort and invalidate old generation before accepting new callbacks. Reverse from current contour toward dock or retarget current bounds; do not queue animations. | Ignore late results, not confirmed writes. Escape cancels outside IME or nested controls. Restore trigger if focus was inside; preserve external focus. |

Reserve a 44 CSS px target including label, visible focus independent of rim, Tab into group, arrows change choice, Space selects, explicit Continue commits. Keep search native. Editorial example: 540 px maximum, 360 px minimum reserved, shrink to viewport; browser uses available main width after pushed inspector, address capsule stays editable. No local rail spring. Use `apps/web/components/shell/rail-motion.ts` for coordinated 420 ms travel. Keep five levels: base/rail and [audio drawer](https://linear.app/jovie/issue/JOV-9246), continuous main, pushed details, menus, modal. No new z-plane for the edge.

**Retained gain is a separate hypothesis.** A top view closes the circle. Tilt only in an optional cycle history with comparable, timestamped before/after evidence and a stable unit. Plot signed retained delta, once per confirmed cycle: 10→11→14 yields +1 then +3; 14→13 falls. Missing evidence leaves a gap. Equal turns do not accelerate by default. Creator growth, Log Your Body adjustment cycles and Summer closed loops explain the metaphor, not a guaranteed return. Reduced equivalent: dated values and deltas. Validate activity versus gain with Tim before canon.

## One decision, two placements

`decision.fixture.ts` is a simulated server envelope. Example: `single-choice.v1`, `setup-preview`, revision 1, scope `demo:setup`, open, ordered `music` / `profile`, allowed `answer`. Never accept client authority over scope, prompt, options, action or eligibility. In production the authenticated issuer freezes IDs, labels, order and ranking version. Resolve exact unique IDs or normalized labels through the same handler; “my” gets one clarification, never a guessed answer. Without rich UI use existing safe status plus plain prompt and ordered text options, no markup or generated actions.

| Input | Authoritative handling | Placement |
|---|---|---|
| Open and permitted | Atomic compare-and-set on scoped decision ID + revision + open; validate action and option membership. | One receipt; deliver by normal events. |
| Replay / competing answer | Same answer returns original receipt; different answer conflicts, no overwrite. | Render canonical answer read-only. |
| Superseded / denied | No write. Redact unauthorized details. | Keep permitted history visible, disable expired controls. |
| Timeout | Reconcile receipt before retry with same idempotency key. | Preserve local choice, draft and focus. |

Specific release invite → that release’s claim flow. Music context → music setup with quiet “I’m not here for music.” Unknown → eligible short chooser only if justified. Setup preference cannot change roles, grant access or claim a profile. Rank future versions offline by completed first actions, not clicks. No live reordering. Options here are synthetic; Tim’s whole-flow YC-agent review precedes journey approval.

## Reproduce and hand off

1. **Now, shell independently:** Storybook → Research / Living interface → Study → Shell. Compare no edge and uniform `1px` inset `--app-shell-border` at 52, then 48 with edge held fixed. Radius inherits `--app-shell-radius` (12). `sidebar/context.tsx:117` and `sidebar/sidebar.tsx:118` still duplicate 52; consolidate before any change. Compare matched zoom, viewport and DPR. The supplied crop cannot establish ChatGPT CSS width or top/bottom gradient. Do not ship 48 from this experiment.
2. **Brand:** Canvas → Open → filter → Return; retry Simulate error and Cancel, then repeat under reduced motion. Synthetic 1.8 s + .9 s delays expose partial rendering, not real latency. Review voice, long-work cutoff, true retarget and retained history separately. No production route changes.
3. **Start and Chat:** Start → arrow → Continue → Chat → reload → Start. Test conditions allow failure, denial and supersession. This story uses tab session storage and one shared component, not backend concurrency or real account state. Roll back placement, never receipts.
4. **Before widening:** at measured current decision volume N and replayed 10N/100N, record p95 issue-to-interactive and submit-to-receipt by placement, duplicate event IDs and conflicting rendered answers. Require zero extra inference, read polling and mismatches; ≤1 authoritative write per accepted revision. Reorder and duplicate events in the browser harness; reject label/order drift. No production volume or latency inferred from local fixtures. No scheduler, paid service or gate.
