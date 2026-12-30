# Public Profile Surface Spec — JOV-2020

**Status:** Canonical  
**Date:** 2026-05-08  
**Caching amendment:** 2026-10-24, JOV-8629 (source contract; not deployment evidence)
**Author:** COS coder agent (cos/jov-2020-profile-spec)  
**Input:** `docs/public-profile-hardening-audit.md` (JOV-2019)  
**Consumed by:** JOV-2021, JOV-2022, JOV-2023, JOV-2024, JOV-2025, JOV-2026, JOV-2027  

> This document is the canonical UX contract for the public profile epic. Implementation sub-issues MUST cite this spec. When a finding conflicts with this spec, update this doc and cite the amendment.

The first-cohort taste cut line is locked separately in
[`product/canonical-artist-site-experience.md`](product/canonical-artist-site-experience.md).
That contract uses Tim White's live site as the reference journey and is the
input to JOV-6572 certification; this document continues to own the general IA.

---

## 1. Route Categories

Every route under `/{username}` belongs to exactly one category. Category membership determines tab bar visibility, caching strategy, shell chrome, and back behavior.

### 1.1 Top-Level Profile Section

Routes rendered inside the compact profile surface, showing the bottom tab bar.

| Route | Active Tab | Notes |
|---|---|---|
| `/{username}` | Home | Profile root; canonical primary surface |
| `/{username}?mode=profile` | Home | Alias — same as root |
| `/{username}?mode=listen` | Music | DSP list in tab panel / drawer |
| `/{username}?mode=tour` | Events | Always a destination. Empty vs no-surface copy is Wave 1 (JOV-6197). |
| `/{username}?mode=subscribe` | Home | Get updates is an action, not an equal-weight destination. Home stays active. |
| `/{username}?mode=releases` | Music | Releases overlay; Music destination stays active |
| `/{username}?mode=about` | About | First-class destination on compact and wide |
| `/{username}?mode=contact` | Home | Contact drawer overlay; Home tab stays active |
| `/{username}?mode=pay` | Home | Pay drawer on mobile; panel on desktop; Home tab stays active |

### 1.2 Secondary Task Flow (Full-Page, No Tab Bar)

Standalone pages with their own visual surface. No profile bottom tab bar. User arrives from an external link, campaign, or direct navigation. Back returns to the referring context, not to the tab bar.

| Route | Purpose | Caching |
|---|---|---|
| `/{username}/alerts` | Campaign-linked subscribe landing; reads `?s=` source code client-side | Per-request publication decision (§6) |
| `/{username}/notifications` | Legacy notifications redirect | Per-request profile metadata (§6) |
| `/{username}/{slug}` | Content smart link / release landing page | ISR (`revalidate = 300`) + `generateStaticParams` for featured profiles |
| `/{username}/{slug}/{trackSlug}` | Track smart link | ISR (`revalidate = 300`) |
| `/{username}/{slug}/sounds` | "Use this sound" page | ISR (`revalidate = 300`) |
| `/{username}/{slug}/download` | Promo download gate | Server-rendered |

### 1.3 External Action

Routes that exist solely to redirect or execute a side-effect. They do not render a UI surface. Back does not apply.

| Route | Behavior |
|---|---|
| `/{username}/claim` | Route handler (`route.ts`); initiates claim flow |
| `/{username}/shop` | Server fetch Shopify URL → redirect; `ShopRedirectClient` client-side fallback; `robots: index: false` |
| `/{username}/tip` | Legacy redirect → `/{username}?mode=pay` (preserves `?source=`) |

### 1.4 Redirect Sink (Mode Redirect)

Routes that exist only to redirect to a `?mode=` equivalent on the profile root. Rendered entirely server-side via `redirectToProfileMode()`. No page UI. No tab bar.

| Route | Redirects To |
|---|---|
| `/{username}/about` | `/{username}?mode=about` |
| `/{username}/contact` | `/{username}?mode=contact` |
| `/{username}/listen` | `/{username}?mode=listen` |
| `/{username}/pay` | `/{username}?mode=pay` |
| `/{username}/releases` | `/{username}?mode=releases` |
| `/{username}/subscribe` | `/{username}?mode=subscribe` |
| `/{username}/tour` | `/{username}?mode=tour` |

All redirect sinks issue HTTP 307. Future implementation may upgrade to 308 permanent — that is a JOV-2027 decision, not a JOV-2020 decision.

### 1.5 System / Utility State

Routes that represent loading, empty, error, or unavailable states, not product navigation.

| State | Mechanism | Notes |
|---|---|---|
| 404 — unknown artist | `notFound()` in `ArtistPage` → `not-found.tsx` | Renders `PublicPageShell` (marketing nav); see §4.4 for canonical decision on shell choice |
| Profile error | `error.tsx` → `PublicPageErrorFallback` with `context='Profile'` | Shown when `getProfileAndLinks` returns `status === 'error'` |
| Release error | `/{username}/[slug]/error.tsx` → `ErrorBoundary` with `context='Release'` | |
| Unknown sub-path | `/{username}/[...slug]` catch-all → 307 redirect to `/{username}` | Silently swallows unknown sub-paths; see JOV-2027 for intent clarification |

---

## 2. Tab Strip Contract

### 2.1 Canonical Destinations (JOV-6198)

Exactly four equal-weight destinations. Order, labels, availability, active
state, and fallbacks are owned by `apps/web/lib/profile/route-config.ts`.
Devices may arrange; they must not independently decide what exists.

| Position | Mode | Label | Compact | Wide |
|---|---|---|---|---|
| 1 | `profile` | Home | tab strip | top nav |
| 2 | `listen` | Music | tab strip | top nav |
| 3 | `tour` | Events | tab strip | top nav |
| 4 | `about` | About | tab strip | top nav |

Get updates (`subscribe`) is an action, not a destination. Claimed-only
fan-capture still gates the action. More remains a menu trigger, not a tab.

### 2.2 Tab Bar Visibility Rules

| Context | Tab Bar Visible? |
|---|---|
| Any route in Category 1 (Top-Level Profile Section) | Yes — always |
| Any route in Category 2 (Secondary Task Flow) | No |
| Any route in Category 3 (External Action) | No |
| Any route in Category 4 (Redirect Sink) | No — user is redirected before a UI renders |
| Any route in Category 5 (System / Utility State) | No |

Implementation note: `showBottomNav` is currently hardcoded to `true` in `ProfileCompactSurface`. This is correct for Category 1 routes. It is not exposed as a prop. JOV-2024 may add conditional logic — do not change this before that issue is in progress.

### 2.3 Events availability

Events shows only when the profile has events (JOV-14241). A `?mode=tour`
request on a profile with no events renders Home. Wave 1 (JOV-6197) owns the
empty-surface vs no-upcoming copy and notify.

### 2.4 Active State Determination

Active destination is `resolvePublicProfileActiveDestination()` in
`apps/web/lib/profile/route-config.ts`. Both shells must consume it. The
canonical request route (profile pathname and any supported mode query) supplies
the initial mode. Render `aria-current="page"` on the active navigation item on
first paint, including Home on a bare profile pathname, before hydration.

Review changes to either shell by checking the active button on a fresh
document and after refresh at compact and wide widths. The Golden Path live
canonical profile navigation check certifies this as
`profile/nav-survives-refresh`.

- `tour` stays Events even when no dates exist.
- `about` selects About.
- `subscribe` / notifications overlay keeps Home active and marks Get updates
  as the active action.
- `releases` keeps Music active.
- `contact` / `pay` / `menu` keep Home active.
- Unknown modes fall back to Home.

### 2.5 Behavior on Direct Load / Refresh / Deep Link / Back

| Scenario | Behavior |
|---|---|
| Direct load of `/{username}` | Destinations render; Home active; profile data fetched server-side with a fresh publication decision (§6, JOV-8629) |
| Direct load of `/{username}?mode=listen` | Destinations render; Music active; drawer or tab panel opens to DSP list |
| Direct load of `/{username}?mode=subscribe` | Destinations render; Home active; Get updates action/flow visible when fan-capture is allowed |
| Direct load of `/{username}?mode=tour` | Destinations render; Events active |
| Direct load of `/{username}?mode=about` | Destinations render; About active |
| Direct load of `/{username}?mode=releases` | Destinations render; Music active; releases overlay opens |
| Browser refresh on any `?mode=` | Page reloads; the same mode is restored from the URL (no state is lost) |
| Browser back from a drawer mode | Returns to the previous `?mode=` in the browser history stack (via `history.pushState`). If the drawer was opened from Home, back returns to Home. |
| Browser back from `/{username}/alerts` | Returns to the referring page (external or profile root); does not return to the tab bar |
| Deep link to `/{username}/listen` | Server redirect to `/{username}?mode=listen`; browser loads profile with Music tab active |

### 2.6 Tab Strip Placement and Bottom Safe Area

Compact profiles render the tab strip in the page, under the identity header
(photo, name, one action row) and above the first card (Pen `D9kdx`; Tim,
Dec 22, JOV-17936). The order is photo and name, buttons, tabs, content.

Each tab is an icon from the app's Lucide set, about 20px at one line weight:
house (Home), music note (Music), calendar (Events) and person (About). The
word stays the accessible name (`aria-label`), so keyboard and screen reader
use is unchanged (Tim, Dec 23, 8:26 PM PT: "Icons"). The tabs split the row
into equal columns, each at least 44px tall, and two, three or four tabs all
fill the row. The selected icon is near white with a short 2px line under it;
the others are grey. No pill, no box, no divider line. The row leaves 16px
before the first cover or row.

A tab with nothing in it is not drawn: no Events without events (§2.3), and
no Music when the profile has no releases and no streaming links.

The strip sticks under the floating top chrome while the page scrolls and
takes a flat scrim only while stuck. There is no bottom bar.

Content inside Category 1 routes applies only the bottom safe-area inset,
`CONTENT_SAFE_AREA_BOTTOM_PADDING` (`pb-[var(--profile-bottom-nav-height)]`),
where `--profile-bottom-nav-height` is
`max(var(--space-4), env(safe-area-inset-bottom)) + var(--space-2)`.

### 2.7 Desktop and Tablet Behavior

| Viewport | Tab Bar Behavior |
|---|---|
| < 768px (mobile) | Tab strip renders in the page under the identity header and sticks under the top chrome |
| 768–1179px (tablet / compact mode) | Same tab strip inside the inset profile card |
| ≥ 1180px (desktop) | `ProfileDesktopSurface` is loaded via `dynamic()`. Desktop layout uses its own navigation and panel composition instead of a bottom drawer. The compact surface and its tab strip do not render. Desktop arranges the same four destinations in top chrome. It must not invent Alerts-only destinations or hide Events when empty. |
| ≥ 1180px (explicit embedded preview) | The compact surface may render only inside a labeled preview frame with a keyboard-operable exit to the full profile. |

Optimization contract: `apps/web/data/publicProfileDesktopOptimization.ts` (JOV-INV-012). Exposure and outcome reuse existing `profile_claim_banner_impression` / `profile_claim_banner_click` analytics; do not add a parallel stack.

Desktop and compact share one destination/action contract (JOV-6198).

### 2.8 Maximum Destinations Before Overflow

The shared contract has exactly **four destinations**. Compact uses a 4-column
tab strip. Wide uses top-nav chips. More is not a destination. Get updates
must not be added as a fifth equal-weight slot.

---

## 3. Navigation Contract

### 3.1 Top-Level Navigation Uses Route Changes

Mode changes at the top level (Home ↔ Music ↔ Events ↔ About) MUST update the URL via `history.pushState` to `/{username}?mode=<mode>`. This ensures:
- Browser back and forward work correctly.
- Deep links share the correct state.
- Server-side rendering on direct load produces the correct active tab.

Fake local state (`useState` toggling between sections without URL change) is banned for primary tabs.

### 3.2 Secondary Flows Use Full-Page Routes

Secondary flows that require their own metadata, full chrome replacement, or paid-traffic landing pages MUST be separate Next.js pages (`/{username}/alerts`, `/{username}/{slug}`, etc.), not drawer states or query-param toggles on the profile root.

Drawers are for **contextual overlays** that enhance the current profile context. Drawers are not a substitute for a full-page route when:
- The content needs its own metadata (OG, Twitter, JSON-LD).
- The content is linked from external sources (campaigns, QR codes).
- The content is a complete task flow with its own entry and exit points.

### 3.3 Back Behavior

| Navigation | Back Result |
|---|---|
| Tab click (pushes `?mode=X`) | Previous `?mode=` or profile root |
| Drawer open (does not push new entry in history) | Drawer closes; same `?mode=` remains active |
| Redirect sink (`/{username}/listen`) | Back returns to the page that linked to the sink |
| Full-page secondary (`/{username}/alerts`) | Back returns to the referring page |

Back must never strand the user on a dead-end state. Every navigable state must have a clear exit. Drawers close on backdrop tap, swipe-down (Vaul), and Escape (desktop). Full-page secondary routes show a back affordance in their own chrome.

### 3.4 No Drawer-Only Access

Every profile mode that is a user destination MUST be reachable by URL. The following modes have URL-addressable entry points:
- `/{username}?mode=listen` — Music/DSP list
- `/{username}?mode=subscribe` — Alerts opt-in
- `/{username}?mode=tour` — Tour dates (when available)
- `/{username}?mode=releases` — Releases/discography
- `/{username}?mode=about` — Bio/about
- `/{username}?mode=contact` — Contact channels
- `/{username}?mode=pay` — Tip/pay

No mode may be accessible only via a drawer trigger without a corresponding URL entry point. Modes that lack a URL today (e.g., contact, about) are reachable via the redirect sinks (`/{username}/contact`, `/{username}/about`).

### 3.5 No Overlay / Embedded-Form Dead Ends

Inline forms and embedded components within the profile surface MUST have:
1. A clear dismiss / close affordance (X button, backdrop tap, or Escape).
2. A success state that returns the user to the profile context (not a blank or broken state).
3. An error state that keeps the user on the form with an error message — not a full-page error.

---

## 4. Alert / Subscribe Contract

### 4.1 Canonical CTA Label

The canonical label for the primary alert/subscribe call-to-action is:

**"Get alerts"**

This label is used on:
- The primary submit button in `AlertGrowthLanding` (full-page landing, `/{username}/alerts`)
- The submit button in `ProfileInlineNotificationsCTA` (inline form, `?mode=subscribe`)
- The Alerts tab label in the bottom tab bar

**Banned alternatives:** "Subscribe", "Notify me", "Follow", "Get notified", "Stay updated", "Be the first", "Sign up", "Join". Do not introduce new variants without human product approval.

### 4.2 Canonical Destination

The canonical entry point for a fan arriving from an external campaign link (SMS, email, social) is `/{username}/alerts`. This page is the single durable URL for alert campaigns.

The inline form at `?mode=subscribe` is the in-profile entry point (accessed from the Alerts tab). It is not a campaign landing page.

### 4.3 Canonical Decision: `/notifications` vs. `/alerts`

**The `/{username}/notifications` route is a legacy dead-end. Its canonical status is: deprecated, redirect to `/{username}/alerts`.**

Rationale (from audit §4.1): Two separate full-page subscribe surfaces exist with overlapping intent. `/alerts` is the campaign-linked surface (full metadata; fresh publication required by §6). `/notifications` has no entry point from the profile, no clear product intent, and no test coverage. Deduplication is a JOV-2027 task.

Until JOV-2027 ships, `/notifications` continues to serve its current behavior. After JOV-2027 ships, `/notifications` issues a 301 permanent redirect to `/{username}/alerts`.

### 4.4 Canonical Decision: 404 Shell

**The `/{username}/not-found.tsx` 404 page continues to use `PublicPageShell` (marketing nav) until a future issue explicitly changes it.** This decision is intentionally deferred. JOV-2027 may address it if the team decides the 404 experience needs to match the profile shell.

### 4.5 One Full-Page UI

`/{username}/alerts` is the single canonical full-page subscribe UI. `AlertGrowthLanding` is the canonical component for this surface. No new full-page subscribe surfaces may be created without deprecating an existing one.

### 4.6 Fan email confirmation

On all devices a new email submission counts as a fan. Only the verification
email may reach a pending fan. The original profile and the alerts landing
page display the same receipt. Refresh its status on reload and on return
using only a signed read-only receipt.

The following 390 px references define the states and actions for JOV-17787.

| State | Behavior |
|---|---|
| [Pending](screenshots/jov-17787/pending.jpg) | Show “You’re on the list” and ask the fan to check their email. |
| [Verification email](screenshots/jov-17787/email.jpg) | One button opens the artist profile. The link expires after 24 hours. |
| [Confirm](screenshots/jov-17787/confirm.jpg) | Show the action even in a fresh browser. Opening the page leaves consent unchanged. |
| [Saving](screenshots/jov-17787/saving.jpg) | Submit once on tap. Hide the action while saving. |
| [Confirmed](screenshots/jov-17787/confirmed.jpg) | Keep the message until dismissed. Leave the artist’s music available on the same page. |
| [Resend](screenshots/jov-17787/resend.jpg) | Offer another link after 30 seconds in the submitting tab. |
| [Sending](screenshots/jov-17787/sending.jpg) | Prevent another request while sending. |
| [Delivery failed](screenshots/jov-17787/failed.jpg) | Keep the signup and offer another attempt after the cooldown. |
| [Retry](screenshots/jov-17787/retry.jpg) | Let the fan retry a failed confirmation without opening the email again. |
| [Invalid or expired](screenshots/jov-17787/invalid.jpg) | Explain how to request a fresh link. |

### 4.7 Error State

Subscribe errors are shown inline within the form. The error message is not a toast — it is an error message rendered inside the form, adjacent to the offending field. The user remains on the form. The form fields are not cleared.

Generic error copy: **"Something went wrong. Try again."**  
Email format error: **"Enter a valid email address."**  
Invalid email link: **"This link is no longer valid"**

### 4.8 Canonical Analytics Event Set

The following events are the canonical set for the alert/subscribe flow. Implementation sub-issues MUST NOT introduce new subscribe-adjacent event names.

| Event | Fired When |
|---|---|
| `subscribe_step_reveal` | Subscribe form opens / step advances |
| `subscribe_click` | User clicks the primary subscribe button |
| `notifications_subscribe_attempt` | Subscribe API call initiated |
| `notifications_subscribe_success` | Signup accepted, including pending email |
| `notifications_subscribe_error` | Subscribe API call failed |
| `funnel_step` | `fan_subscribe` records `subscribed` on submit and `confirmed` on the first successful email confirmation |
| `sms_intent_create_attempt` | SMS intent initiated |
| `sms_intent_create_success` | SMS intent created |
| `sms_intent_create_error` | SMS intent failed |
| `sms_native_sms_opened` | Native SMS app opened |
| `sms_subscription_confirmed` | SMS subscription confirmed |
| `sms_join_code_expired` | SMS join code expired before use |
| `name_capture_shown` | Name capture step displayed |
| `name_capture_submitted` | Name captured |
| `name_capture_skipped` | Name capture skipped |

The anonymous funnel carries only coarse device and in-app browser context alongside the standard funnel fields. Other profile events include `{ artist_id, handle }` as base properties. Additional properties per event are in `useSubscriptionForm.ts`.

### 4.9 No Duplicate Drawer / Embed Variants

The inline form (`ProfileInlineNotificationsCTA` via `ArtistNotificationsCTA`) and the full-page landing (`AlertGrowthLanding`) are the only two subscribe surfaces. No new drawer-only or embed-only variants may be added. The `SubscribeDrawer` component is orphaned (no live callers per audit §2.3) and is scheduled for deletion in JOV-2021.

---

## 5. Copy Contract

### 5.1 Tab Labels (Fixed)

| Tab | Label |
|---|---|
| Profile / Home | Home |
| Listen / Music | Music |
| Tour / Events | Events |
| About | About |
| Get updates action | Get updates |
| More menu trigger | More |

These labels are not translated in the initial implementation. Internationalization is out of scope for JOV-2021..JOV-2027.

### 5.2 CTA Labels

| Action | Label |
|---|---|
| Primary subscribe button (full-page) | Get alerts |
| Primary subscribe button (inline) | Get alerts |
| SMS subscribe button | Get alerts via text |
| Email confirmation button | Confirm |
| Email resend action | Resend |
| Name capture continue | Continue |
| Name capture skip | Skip |
| Birthday capture continue | Continue |
| Birthday capture skip | Skip |
| Success dismiss / close | Done |
| Subscribe manage (already subscribed) | Manage alerts |
| Pay / tip primary | Send a tip |
| Contact primary | View contacts |
| Listen / DSP primary | Listen |

### 5.3 Helper Text

| Context | Copy |
|---|---|
| Subscribe email step | Enter your email to get alerts from {artistName} |
| Subscribe email placeholder | Email address |
| Pending email | Check your email to confirm updates. |
| Subscribe name step | What's your name? (optional) |
| Subscribe birthday step | When's your birthday? (optional) |
| Subscribe success heading | You're all set |
| Subscribe success body | You'll get alerts from {artistName} |
| Alerts tab empty state (no subscription) | Get alerts from {artistName} |
| Events tab empty state (no tour dates) | No upcoming tour dates |
| Music tab empty state (no releases) | No releases yet |

### 5.4 Validation Errors

| Validation | Message |
|---|---|
| Email missing | Enter your email |
| Email format invalid | Enter a valid email address |
| Invalid link | This link is no longer valid |
| Expired link | Sign up again for a new link. |
| Server error (generic) | Something went wrong. Try again |
| Rate limit | Too many attempts. Try again later |

### 5.5 Empty State Rules

1. Empty states use sentence case, not Title Case.
2. Empty states never use emoji.
3. Empty states reference the artist name or context where possible (e.g., "No upcoming tour dates" rather than "Nothing here").
4. Empty states on the profile surface do not show actions that are already visible in the tab bar (no "Get alerts" button in the Alerts tab empty state if the subscribe form is already rendered above it).

### 5.6 Truncation and Wrapping Rules

| Element | Rule |
|---|---|
| Artist display name (hero heading) | Single line; truncate with `text-ellipsis overflow-hidden whitespace-nowrap` at container width |
| Artist bio / about text | Multi-line; truncate at 3 lines with `line-clamp-3` on the home tab rail; full text in the About drawer |
| Release title (cards and rows) | Single line; truncate with ellipsis |
| Tab labels | Fixed width per tab cell; labels do not wrap or truncate (labels are short by spec) |
| CTA buttons | Labels do not wrap; button width expands to fit label |
| Error messages | Multi-line allowed; no truncation |
| Tour date venue / city | Single line; truncate with ellipsis at container width |

### 5.7 Missing Data Rules

**EVENT: JOV-5189.** Missing tour dates change the Events panel content, not
destination availability; §2.3 applies to compact and wide navigation.

| Field | Behavior When Missing |
|---|---|
| Artist display name | Fall back to `@{username}` handle |
| Artist avatar | Fall back to initials avatar (first letter of display name or handle) |
| Artist bio | Omit bio section entirely (do not show a placeholder) |
| Tour dates | Keep Events in compact and wide navigation; show the Events empty state (§2.3) |
| Latest release | Show `ProfilePrimaryActionCard` default/empty variant (not a skeleton) |
| Social links | Omit social icon row entirely |
| Contact links | Omit contact trigger from More menu |
| Shopify URL (shop) | `/{username}/shop` renders a "Shop not available" state via `ShopRedirectClient` |

### 5.8 Copy Table for Implementation Sub-Issues

Implementation agents may lift this table verbatim into code. Strings are the canonical source of truth. Do not use string literals not in this table without adding them here first.

```
KEY                              | VALUE
---------------------------------|----------------------------------------------------
tab.home                         | Home
tab.music                        | Music
tab.events                       | Events
tab.alerts                       | Alerts
tab.more                         | More
cta.get_alerts                   | Get alerts
cta.get_alerts_via_text          | Get alerts via text
cta.confirm                      | Confirm
cta.resend                       | Resend
cta.continue                     | Continue
cta.skip                         | Skip
cta.done                         | Done
cta.manage_alerts                | Manage alerts
cta.send_a_tip                   | Send a tip
cta.view_contacts                | View contacts
cta.listen                       | Listen
helper.subscribe_email           | Enter your email to get alerts from {artistName}
placeholder.email                | Email address
helper.check_email               | Check your email to confirm updates.
helper.subscribe_name            | What's your name? (optional)
helper.subscribe_birthday        | When's your birthday? (optional)
success.heading                  | You're all set
success.body                     | You'll get alerts from {artistName}
empty.events                     | No upcoming tour dates
empty.music                      | No releases yet
empty.alerts                     | Get alerts from {artistName}
error.email_missing              | Enter your email
error.email_invalid              | Enter a valid email address
error.invalid_link               | This link is no longer valid
helper.expired_link              | Sign up again for a new link.
error.generic                    | Something went wrong. Try again
error.rate_limit                 | Too many attempts. Try again later
fallback.display_name            | @{username}
```

---

## 6. Canonical Decision: Fresh Publication / Cookies (JOV-8629)

### 6.1 The Problem

A previously public profile body can outlive publication withdrawal when shared
HTML or data-cache invalidation fails. A cached success cannot authorize another
anonymous request. This privacy requirement supersedes JOV-2023's hourly profile
ISR decision; separately published release and asset authority remains unchanged.

### 6.2 The Canonical Decision

**Read current publication before serving each profile representation.**

1. The canonical profile loader reads publication (`id`, `is_public` by
   `username_normalized`) from storage on every request. Only after that fresh
   read permits the same profile id may it return the non-authority profile
   body, which is cached cross-request (`unstable_cache`, tags `profiles-all` +
   `profile:<handle>`, 1h, `ok` bodies only, expired immediately on privacy
   changes). A cache miss, cache-store failure or a handle now owned by a
   different profile id reads the body fresh. Redis is still bypassed. React
   `cache()` deduplicates within one request. Authoritative profile and OG
   readers propagate storage failures rather than treating them as absent rows;
   missing/private profiles disclose no profile body.
2. The canonical profile page and its rewritten modes are ISR (`revalidate =
   3600`), and the cached body is never the access decision. On every request
   to `/<username>`, the proxy (`lib/routing/profile-publication-edge.ts`)
   reads publication from storage in-process (`lib/profile/publication-read.ts`:
   one Neon HTTP query, 1.5s timeout, no function hop). Missing, withdrawn, deleted and renamed-away handles get a
   no-store 404, and a failed or slow decision gets a no-store 503, before any
   cached body is served. RSC, prefetch and `?mode=` requests share the path
   and pass through the same gate. Real top-level routes are excluded by
   `STATIC_TOP_LEVEL_ROUTE_SEGMENTS`, which a guard test keeps equal to `app/`
   and `public/`. The shared username layout keeps its default behavior, so
   release descendants keep their own caching and publication rules.
3. Profile text, feeds, calendars and OG responses cannot reuse an old public
   body after withdrawal. Feed/calendar responses use `no-store`.
4. Existing cache invalidation still refreshes other facts; invalidation success
   is not the public-access decision.
5. Anonymous visitor personalization stays client-side after hydration. The
   tracking HMAC may still be generated server-side without a viewer-cookie read.

Shipped 2026-11-01: profile latency regressed once every request re-read the
full body (staged-build alias budgets: median 822-1068ms and p95 up to 2.3s,
every canonical document a cache MISS, against a 490-590ms median before), so
non-authority facts are now cached behind the fresh publication decision
described in item 1. Caching the body alone didn't recover the budget (the
cost was the per-request uncached render, not the body query), so the
document is ISR-cached again behind the per-request proxy gate in item 2. The staged
field-policy parser does not enable a field setting or change audience authority;
complete privacy acceptance remains tracked by JOV-8629.

### 6.3 What Must Not Regress

- Publication withdrawal and storage failure must never reuse a prior public body.
- Missing/private profiles and unavailable storage remain distinguishable.
- Public metadata and JSON-LD remain server-rendered when publication permits them.
- The `ProfileViewTracker` HMAC-based visit tracking still runs on hydration.
- Anonymous visitor personalization stays client-side after hydration.
- Separately published releases retain their existing publication and cache rules.

---

## 7. Sub-Issue Reference Map

| This Spec Section | Implements | Sub-Issue |
|---|---|---|
| §2 (Tab Bar Contract), §3 (Navigation Contract) | Bottom tab consistency, drawer-vs-tab routing | JOV-2024 |
| §4 (Alert/Subscribe Contract) | Subscribe CTA consolidation, orphan cleanup | JOV-2021 (SubscribeDrawer deletion), JOV-2024 |
| §5 (Copy Contract) | Label standardization, error copy, empty states | All sub-issues |
| §6 (ISR/Cookies Decision) | `force-dynamic` removal, cookie extraction | JOV-2023 |
| §1 (Route Categories) §3.4 (No Drawer-Only Access) | Mode redirect sinks | JOV-2024 |
| §4.3 (`/notifications` deprecation) | Route intent clarification | JOV-2027 |
| §1.5 (System States) | 404 shell, error states | JOV-2025 |
| Legacy component cleanup | Dead shell removal | JOV-2021, JOV-2022 |
| CSS variables, design tokens | Token consolidation | JOV-2026 |
| Auth bypass cleanup, pixel tracking | Auth + tracking hardening | JOV-2025 |
| Vaul scroll conflicts, YouTube embed, Venmo fallback | Embed + scroll risk | JOV-2029 |
| OG image reliability, smart link canonical, robots | SEO hardening | JOV-2028 |

---

## Source parity status (2026-08-13 audit)

`StaticArtistPage` is the active public-profile adapter and renders
`ProfileCompactTemplate` (`apps/web/components/features/profile/StaticArtistPage.tsx:124-161`).
The template reads the 768px and 1180px breakpoints and renders
`ProfileCompactSurface` in its active production composition
(`apps/web/components/features/profile/templates/ProfileCompactTemplate.tsx:314-352,795-885`).
`ProfileDesktopSurface` remains source-visible and barrel/test-covered, but no
production import from the active template was found in this checkout
(`apps/web/components/features/profile/shell/index.ts:36-42`; tests at
`apps/web/tests/unit/profile/profile-compact-template.test.tsx:1364-1455`).
Desktop source parity is therefore **not_proven**. Treat the desktop behavior
described in §2.7 as a specification claim pending source reconciliation, not
as verified production parity.

---

## Appendix: Canonical Component Stack (Active, Not Legacy)

| Layer | Component | File |
|---|---|---|
| Page (RSC) | `ArtistPage` | `apps/web/app/[username]/page.tsx` |
| Layout | `ProfileLayout` | `apps/web/app/[username]/layout.tsx` |
| Data loader | `getProfileAndLinks` | `apps/web/app/[username]/_lib/public-profile-loader.ts` |
| Adapter | `StaticArtistPage` | `apps/web/components/features/profile/StaticArtistPage.tsx` |
| Surface router | `ProfileCompactTemplate` | `apps/web/components/features/profile/templates/ProfileCompactTemplate.tsx` |
| Mobile/tablet surface | `ProfileCompactSurface` | `apps/web/components/features/profile/templates/ProfileCompactSurface.tsx` |
| Desktop surface | `ProfileDesktopSurface` | `apps/web/components/features/profile/templates/ProfileDesktopSurface.tsx` |
| Drawer hub | `ProfileUnifiedDrawer` | `apps/web/components/features/profile/ProfileUnifiedDrawer.tsx` |
| Subscribe CTA (canonical) | `ProfileInlineNotificationsCTA` | `apps/web/components/features/profile/artist-notifications-cta/ProfileInlineNotificationsCTA.tsx` |
| Subscribe CTA (adapter) | `ArtistNotificationsCTA` | `apps/web/components/features/profile/artist-notifications-cta/ArtistNotificationsCTA.tsx` |
| Campaign landing | `AlertGrowthLanding` | `apps/web/components/features/alerts/AlertGrowthLanding.tsx` |
| Surface state | `resolveEmptyState` | `apps/web/components/features/profile/profile-surface-state.ts` |
| Mode registry | `getProfileModeDefinition` | `apps/web/components/features/profile/registry.ts` |
| Profile contracts | `ProfileMode`, `ProfilePrimaryTab` | `apps/web/components/features/profile/contracts.ts` |
