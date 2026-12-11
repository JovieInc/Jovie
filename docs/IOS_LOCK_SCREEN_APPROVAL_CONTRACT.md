# iOS Lock Screen and approval design

Status: proposed company contract, [JOV-16919](https://linear.app/jovie/issue/JOV-16919). Applies to new iOS apps and changes to their system surfaces. Docs/design only: no required CI check, signing, notification enablement, native target, production or App Store changes in this proposal.

## Product default: useful, private, rare

Every iOS app brief and generator output must make an explicit Lock Screen decision, including “none” with a reason. Use a widget for a useful glance, a control for one deliberate action, a Live Activity for a bounded in-progress event, and a notification only when interrupting someone is worth it. Choose the fewest surfaces. No evergreen Live Activity, app launcher disguised as a widget, approval dashboard on the Lock Screen, or default cross-channel duplication.

Initial examples, not shipped claims:

| Product | First candidate | Never reveal on a locked screen |
| --- | --- | --- |
| Jovie | Generic “Open Jovie” only if a more useful existing intent or verified capture entry is not available; prefer none over a redundant launcher. | Unreleased work, names, account or session details. |
| Ovie | One generic, opt-in alert for a qualified approval, through the existing Jovie/Ovie approval queue and sender. Private envelope support is separate. | Actor, project, client, money, destination, record title or decision details. |
| LogYourBody | “Log in LogYourBody” control opens the protected log flow; otherwise none. | Weight, body fat, photos, measurements, health progress or underlying identifiers. |

## Reviewable states: one decision, then quiet

| State | What people see | What happens |
| --- | --- | --- |
| Public / locked | System app identity • “Approval requested” • “Unlock to review.” One action: **Review**. No urgency language, counts, preview details or sensitive identifiers. | Only an authenticated route opens. If previews are disabled, fall back to OS behavior. No write from this state. |
| Unlocked / eligible | Specific decision headline, one line on what changes, optional deadline, explicit **Approve** / **Decline** in the in-app card. | Inline notification decisions may be offered only for opt-in, source-proven, low-risk categories, unlock-required. The current MVP can use Review only. Server checks recipient, workspace, item revision, expiry and actual source action before any write. Guarded actions open the app for step-up authorization; unsupported spending, refunds, outbound or ownership actions remain unavailable. |
| Handled elsewhere | “Already handled” with read-only outcome after authentication; **Done**, no decision buttons. | Server closes the action on all devices, sends best-effort cleanup, and converges badge/queue on next authorized sync. Do not interrupt again. |
| Offline/unverified | “Can’t verify this request offline.” **Try again** or **Close**. | Do not queue a decision on unverified state or show success. After a network timeout on a valid submission, retry with the same idempotency key or fetch the outcome before inviting another decision. |
| Expired or superseded | “This request is no longer active.” **Done**. | No stale action; newer revision appears only if independently eligible under the same noise policy. |

## Delivery, reachability and attention

- One typed outcome and canonical approval ledger, one sender, one logical notification/collapse key per item. Bind revision and authorization separately. Publishing to in-app is discoverability, not a second interruption. Do not send push, text, email and banners for the same item by default. Text is a separate explicitly enabled escalation policy, not a fallback for uncertainty.
- Let user preferences and OS routing choose the primary target where supported (for example, a phone/watch mirrored channel). Only use consented, known capability and authorized tokens; no passive reachability tracking or speculative presence. Focus is respected, not overridden. If you cannot verify a safe target, keep the item in the inbox. APNs acceptance never means the notification was displayed, read, or acted on.
- Start with category opt-in and an intentionally small policy: ordinary items stay inbox-only, only time-relevant high-value approvals can interrupt; propose 3 interruptions per local day and a 30-minute cooldown for ordinary eligible categories before expanding. Apply caps against one shared ledger, not per-device. No repeat alerts for transport retries, no notifications for background cleanup or “nothing to do,” and no auto-approval.
- Duplicate delivery and racing actions converge to one outcome. One server compare-and-set binds authenticated workspace, recipient, item and expected revision; replays return the existing receipt and conflicting, replaced or expired writes fail closed. Use JOV-16658/JOV-16669 as the sole APNs/queue path and JOV-16668/JOV-16908 for shared action authority, not duplicate senders. Offline cleanup isn't instant across devices; server refusal is authoritative.

## Contract and proof

One manifest record per product target: version, owner, minimum OS and capability, chosen recipe or explicit none + reason, user utility, classified data allowlist, redaction, opt-in/dedupe/cooldown (if notifications), scoped route and denied/session behavior, freshness and fallback, proof links. Start with the existing app registration and native scaffold/agent brief inputs; add one offline consumer and shadow report across registered apps. Deliberate-red fixtures cover missing decision, unsafe payload, wrong target or route; no new release requirement before reviewed qualification.

Proof includes both signed device observation and fixtures: locked/unlocked, hidden previews/Always-On, signed out/wrong workspace, Focus/opt-out/no usable target, iPhone plus second supported device, duplicate/racing response, offline expiry/rejoin, other-device cleanup, and stale/denied mutations. Record OS, artifact identity, observed state, receipt and whether a path was unsupported or unrun. Record acceptance by APNs separately from user interaction, measure duplicate interruptions per item, then only expand the policy when device evidence and actual approval usefulness support it.

Primary references: [Apple WidgetKit](https://developer.apple.com/documentation/widgetkit/developing-a-widgetkit-strategy/), [Controls](https://developer.apple.com/documentation/widgetkit/controls-collection), [ActivityKit](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities), [notification actions](https://developer.apple.com/documentation/usernotifications/declaring-your-actionable-notification-types), [APNs delivery](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns).
