# Eleven states, one look

Approved by Tim on 2026-12-26 ("Build all 13"). Issue: JOV-17949. Pictures are in `docs/screenshots/jov-17949-states/`, drawn from the code with a sample artist. Match their layout, spacing and words.

Three of them on a phone: `docs/screenshots/jov-17949-states/phones.jpg`.

Two of the thirteen, `not-saved` and `section-failed`, belong to the shared right rail and are built there. Leave them out.

## For all three builds

- Branch `claude/project-thread-8q1put` holds `components/molecules/StateNotice.tsx` with its story, test and certificate, and `docs/design-system/states.json`. Start from that branch, or stack on its pull request. If it has merged, start from `main`. Use the component; don't write a second one. If a real screen needs a small change to it, make it there and say so.
- White button only when the person is what it waits on. Every other action is a quiet word. No box, no icon chip, no badge, no color. Sentence case for text, Title Case for buttons. Curly apostrophes.
- The bar takes the place of the Ask Jovie bar when the state stops the person from asking, and sits where the bar sits on other pages. It never floats over a page: a page with its own Ask Jovie box shows it there (`useAskBoxCardFailure`), and every other page gets it docked in the frame (`CardFailureDock`). One bar at a time, in this order: approval waiting, card failed, offline, out of messages, update ready.
- Every number and limit comes from the code that enforces it. Never copy one from a picture.
- No new email, notification, feature flag, dependency or price. Change no checkout page, no Stripe webhook, no import or upload logic, unless a line below says so.
- Works at 320, 390, 768, 1440 and 2560 wide, in light and dark, by keyboard and screen reader, with reduced motion. Nothing jumps when a state appears or goes.
- Delete what each one replaces, with its dead copy, styles, stories and tests. Update the stories to the new states, including a long name and right to left.
- Tests check what the customer sees and that the action works, not class names.
- Each build is one pull request that merges on green. Release, sign-up and checkout fixes go first in the merge queue.

## Build A: plan and limits

1. **Card didn't go through** (`card-failed`, `card.jpg`). Ship this first, alone if the rest is slower. When a payment fails, `lib/stripe/webhooks/handlers/payment-handler.ts` turns Pro off, and `SettingsBillingSection` then says "Free plan, Manageable".
   - Add one read-only fact to `/api/billing/status`: Pro is off because a payment failed and hasn't since succeeded. Find a stored fact that proves it (`billingAuditLog`, or the subscription's own status). An account that cancelled, was refunded, or never paid must not get it, and a payment that is still settling must not either. If nothing stored can tell these apart, stop and say what is missing.
   - Settings, Billing: "Jovie Pro" / "Off since your card didn't go through" / Update Card. Receipts / Open below it.
   - Everywhere else in the app: the bar. "Your card didn't go through" / "Pro comes back as soon as it does" / Update Card. Not on checkout, claim or sign-up pages.
   - Update Card opens the existing Stripe portal. Check what paying the open invoice there really does to Pro, and only promise "as soon as it does" if a test proves the paid event turns Pro back on.
   - Both clear by themselves once Pro is back, without a reload.
   - `components/features/dashboard/organisms/SettingsBillingSection.tsx`. Its other states (loading, unavailable, trial, active) use the same row, with the row height kept.
2. **Out of messages** (`messages-out`, `messages.jpg`). `components/jovie/components/ChatUsageAlert.tsx`. The bar replaces the composer: "That's your {limit} messages this week" / "Pro gives you {limit} a week, for {price} a month" / Get Pro. On Pro: "You have more on {day}", no white button. What was typed stays and comes back with the box. Nearly out: one quiet line above the box, no color. The chat stays readable and scrollable.
3. **Needs Pro** (`needs-pro`, `pro.jpg`). One row in place, right where the thing would be, with a lock and a quiet Get Pro. `SmartLinkGateBanner.tsx`: "Which music app people tap" / "First week of each release". (The drawing says "Pro opens these before release day", but free release pages already do.) `SettingsContactsSection.tsx` at its limit: "That's your {limit} contacts" / "Pro has no limit", only if the registry says so. Trial over: "Your trial ended {date}" / "Everything you made is still here" / Get Pro, only if that is true in code. Files in chat: "{n} more files" / "Pro takes them all at once", only if the plan really does.

## Build B: music, apps, files, connection

1. **Music coming in** (`music-importing`, `import.jpg`). `ImportProgressBanner.tsx`, `ReleasesEmptyState.tsx`, `ReleaseStateBanners.tsx`, `ReleaseProviderMatrixNotices.tsx`. One row with the real count, songs already in listed under it. No total yet: no count. Finding links on other services: the same row, "Finding it everywhere else". Failed: "Your music didn't come in" / "{Service} didn't answer" / Try Again; say which service only when known. Some came in: "Some links are missing" / "{n} songs" / quiet See Them.
2. **Connected apps** (`app-connection`, `connect.jpg`). `components/features/connectors/ConnectorCard.tsx`. One row per app: icon, name, one line, one action. Signed out: "Signed out. New {things} aren't coming in." / Sign In, white. Connected: the account, quiet Disconnect. Working: "Up to date". Not connected: what it brings, quiet Connect. Can't be connected here: "Can't connect right now", no action. Rows keep one height. Nothing the old card let people do gets lost.
3. **Getting paid** (`payouts-setup`, `payouts.jpg`). `SettingsPaymentsSection.tsx`. "Paid by fans": "Stripe needs a few more details" / Finish, white. "Stripe is checking. Nothing for you to do.", no action. On: "Goes to {account}" / quiet Open Stripe. Keep Disconnect, quiet. Each comes from Stripe's own account state.
4. **Files going up** (`upload`, `upload.jpg`). `components/jovie/JovieChatSections.tsx` and its attachment hooks. One row per file: name, a thin real progress line and percent. Too big: "Too big. Up to {real limit} works." / Pick Another. Failed for another reason: say it, with Try Again.
5. **Offline, and updates** (`offline`, `update-ready`, `offline.jpg`). One bar in the app shell. Offline: "You're offline" / "Keep this open. Changes save when you're back." Prove that second line first: which edits really wait and save. Where that isn't true, say only "This page may be out of date." A dropped second or two shows nothing. Replace the two one-off offline messages. Update: `components/shell/RuntimeUpdateProvider.tsx`, "A new Jovie is ready" / "Takes a few seconds, and you stay on this page" / Update, quiet Later. Never while something is being typed, sent or uploaded, and Later holds until the next version.

## Build C: what a fan sees

All use shape `fan`, on the artist's own page look.

1. **Song isn't out yet** (`song-not-out`, `listen.jpg`). `app/r/[slug]/ReleaseLandingPage.tsx`, when there is nothing to play. Date in the future: "Not out yet" / "Get it the day it is." / Get Alerts, opening the same sign-up the artist's profile uses. If sign-up isn't available there, no white button. Out already but no links: "No links yet" / "They usually show up within a day." only if we can prove that, otherwise just the title. Quiet More Music to the artist's page. Keep Download files and Share.
2. **Bought, or stopped** (`order-result`, `order.jpg`). `app/[username]/merch/[cardId]/page.tsx`. "It's yours" / "Your receipt is on its way by email." only when the server confirmed payment, and only if that email is really sent. Not confirmed yet: "Checking your payment" and it updates by itself. Stopped: "Nothing was charged" / "It's still here if you want it." / Buy It. Quiet Back to {Artist}. The address bar alone never makes a page say paid.
3. **File link ended** (`file-link-ended`, `files.jpg`). `components/features/library-share/LibraryShareDropSurface.tsx` and any other expired or used-up download. "This link has ended" / "{Artist} can send you a new one." / quiet See Their Page.

## Show it

Attach a real picture from the built app of each state at 390 and 1440 beside its drawing. Say which lines you had to change because the code couldn't back them.
