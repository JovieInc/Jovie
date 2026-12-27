# Admin rail migration inventory (JOV-3675)

Acceptance target for operators: inspecting a row preserves selection, permissions, evidence and every existing decision. The following destinations are planned. They do not certify that the implementation has shipped.

## Common behavior

- Keep the selected record in its workspace. Register one panel through the existing right-panel owner, including the People provider. Preserve inline task presentation. Row or keyboard selection opens it. Clear selection on close or Escape, restore focus to the opener and reset item-specific controls on selection change. Nested dialogs and media viewers close first.
- Use the shared loading, failed load, failed save, locked and not-shared states. Keep retry, success feedback, in-flight disabling and stale-response protection. No selection closes the rail. Drop absent values, empty lists and empty tabs. Distinguish an observed zero from missing measurements.
- Header overflow, row menu and context menu consume the same existing action builder and callbacks, including disabled and conditional items. A footer shortcut invokes that same operation. Keep existing confirmation dialogs, role and permission checks, revision checks and server enforcement. Identifiers stay in operation arguments, copy actions and link targets.
- Use one permanent address when the record owns a public page. Put its effective visibility and toggle first in Details, using the page's own access check. A related profile link does not establish ownership. Never infer access from claim, verification or certification.
- At 1440 and 390 pixels check each full, new and long-name case. Check equal centered metric columns, number above label, 20 px padding, tabs at 218 px when multiple, no bar when single, and access to long content and the footer.

## Creator

- AdminProfileSidebar and AdminCreatorProfilesUnified → avatar, display name or username, handle, verification or claim state and location in identity. Destination count → metrics. Copy and open profile → permanent link.
- About → Details with bio, genres, hometown and active-since year. Social, Music and Earn → populated destination lists with label, platform and open URL. Preserve disabled photo downloads and old-release exclusion.
- Unclaimed identity enrichment → Details with status, share readiness, MusicFetch and MusicBrainz checks, conflicts by platform and destination count. Retain low-evidence, unchecked, partial, skipped and missing results.
- Algorithm → on-demand diagnosis for a Spotify artist. Preserve loading, failure, unavailable source, no comparisons and ready states. Show verdict, confidence, explanation, checked time, resolved/attempted artists, measured score, size mix, meaning, next actions and warnings. Compared artists retain picture, name, size, popularity and delta, followers and genre overlap. Missing Spotify link → add-link guidance when useful.
- useContextMenuItems → refresh ingest with busy/error handling, verify/unverify, feature/unfeature, enable/disable marketing email, view profile, copy email signature, preview signature, copy claim link, send invite and delete creator/user. Preserve claim and token eligibility, invite and deletion dialogs and existing bulk scope.

## User

- AdminUserDetailDrawer → avatar fallback, name, email, plan and active/deleted state. Profile completion (name, email, customer, subscription, undeleted) and loaded destination count → metrics. Linked profile → open/copy. Social and music links → destination list with display text or platform.
- Signup and deletion dates and billing association → Details. Keep customer reference available by copy without printing it. Email, user and Clerk reference copies → buildAdminUserActions with clipboard success/failure. Open in Clerk only when linked. Suspend or restore according to suspended/banned status, preserving the moderation flow.

## Admin contact

- AdminContactsTable → display name, email or handle, lifecycle stage and certification. Tags and checked source classes → Details. Confirmed, rejected and unresolved counts → metrics. Stale count → independent freshness warning, since it overlaps decisions.
- Evidence → grouped review flow. Keep label, value, source link, source, observation date, confidence, rationale, active and recorded decision. Yes, No and Unsure submit the current key and revision. Save a nonblank corrected canonical name or handle as No. Disable the pending item.
- Certify current profile → footer with canCertify, evidence revision and pending guard. Approve and Mark Churned → lifecycle actions, disabled for current stage or pending write. Activity → previous/new stage, actor type and timestamp. Preserve fetch cancellation, load/save errors, updated certification and refresh. Network contacts keep tags and skip customer lookup and writes.

## Feedback

- AdminFeedbackTable → reporter name, email, source, submitted time and pending/dismissed state including dismissal date. Message → first text section in Details, then classification and disposition. Context → populated structured values. Keep identity references available to copy without showing raw IDs.
- buildFeedbackActions → copy as Markdown and dismiss with dismissal disabled while pending or already dismissed, request errors and refresh. Copy all as Markdown remains a table action.

## Outbound message

- OutboundRail and OutboundWorkspace → picture, name, handle, channel, queue and approval state. Subject and body → first text in Details. Keep email-only subject, DM body, edited draft, save draft and approve copy in the editor. Reset on lead or message change. Approval requires certified facts, matching reachable channel, nonblank body and no pending action. Approval does not send.
- Profile and source → open links. Coverage → confirmed, rejected and unresolved metrics plus stale count, missing source classes and revision-bound facts. Evidence → active fact, category, label, recorded value, cleaned name suggestion, source and link, observation, rationale, recorded decision and revision. Keep Yes/No/Unsure, name/handle correction, blank validation, save and recertification.
- Readiness → one next step using existing priority. Review source/profile, focus facts/message, refresh evidence or certify current facts. Preserve missing profile/channel/draft, judge and compliance gates, possible non-artist note, relationship hold/notes, conflicts, incomplete or stale evidence, pending, failed, held, rejected with reason, stale target/copy, draft, approved, queued/sent, replied, claimed and paid distinctions.
- Hold and Reject → shared actions with current bulk targeting, reason selector and destructive confirmation. Preserve J/K row navigation, brackets for active fact, Y/N/U decisions, A/H/R approval, hold and rejection, and X bulk selection. Ignore shortcuts in editors, menus and dialogs. Keep sending closed.

## Review item

- FounderReviewRegistry → title, scope, eyebrow and decision status. Description, status, access, gate, source and readiness reason → Details. Canonical references, invariant evaluation and test receipt summaries → Evidence. Media → thumbnail, alt text, labels, count, open first or selected image/video and navigate viewer.
- Founder note → decision editor. Keep local draft scoped to item and evidence digest, discard draft, Needs Work with required note and Certify For Taste. Preserve ready/collecting, certified/needs work, current decision with time, reviewer and notes, disconnected query, unavailable reason, pending and failure states. Hide decision controls once decided. A draft grants no approval. Keep server eligibility and evidence binding.

## Shipping row

- ShippingMatrix → title and attention (blocked, failing, stalled, queued or OK). Issue and PR references → labeled links. Stage, checks rollup, queue state/position, owner, branch, head revision, opened time, attempt, last transition or update and next expected action for queued, running, retrying (scheduled or backoff), blocked, in review, merge queued, merged and production verified → metrics when measured and Details otherwise. Failing checks → list. Omit absent external links and unknown values.
- SummerReconcileSection → request reconciliation only when indicated. Keep read-only, pending, new/existing persisted receipt and denial states. Preserve receipt reference for copy and all server checks for authority, origin, deployment, pinned target, upstream availability, completion, drift, persistence and transport failures. Repeated requests stay idempotent.

## Certification

- CertificationDetailRail and OvieCertificationsWorkspace → subject title, domain, surface, state and update age. Blocker count → metric. Details → owner, source paths, links, blockers and stale approval warning. Copy subject ID → shared actions.
- Evidence → tier statuses, repository and revision, receipts with summary, result and safe reference links or plain references. Activity → history summary, actor and time. Keep selection and tab reset, filters and walkthrough navigation.
- Walkthrough → existing flow when canStartWalkthrough allows it. Worker note and decisions → editor with approve, request changes requiring trimmed notes and reject with confirmation. Keep unavailable reason, pending decision, decision error, current digest and reset on evidence change.

## Operator task

- OperationalTasksPanel → task shape with title, workflow state, priority, attempt, scheduled retry, update time and Linear link. Preserve task-to-matrix projection for attention, transition, checks, queue, branch, owner, head revision, timestamps, failure list, PR evidence, next action and the same guarded reconciliation operation and outcomes as shipping.
- Keep page registration and standalone selection, open/close, task focus and feed freshness, stale-after-error, sync failure and idle states in the workspace. No feed state implies an individual task decision.
