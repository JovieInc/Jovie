# Checkout set: the $20 page, paid, confirm it's you, confirmed

Approved by Tim on 2026-12-26 from these drawings ("Build the new checkout"). Build them as drawn.
Issue: JOV-17982. Demo artist in the pictures is Ivo Lindqvist, sample data only.

- Pictures: the `.webp` files here. Exact sizes, spacing, colours and copy: `drawing-source.mjs` (plain HTML and CSS). Translate to our tokens and components; add no new raw colours where a token fits.
- One accent per page: blue. Logo is the Jovie wordmark, top left. Buttons 32px tall, 44px tap area, flat. No grid lines, no new dependency, no feature flag, no em dashes.
- Works at 320, 390, 768, 1440 and 2560 wide, keyboard, screen reader, reduced motion, 200% zoom. The Start button sits above the fold at 390x664.

## Order of work

1. The stall fix (`codex/jov-17982-checkout-stall`) ships first and alone. Start from main once it has merged; if it hasn't, start from its branch and rebase. Keep its error text, second-try line and timing exactly as they are.
2. PR A: the $20 page. PR B: paid, confirm it's you, confirmed, sidebar card. Each merges on green by itself. Don't stack more than two.

## A. The $20 page (`/onboarding/checkout`)

Three versions, all driven by the artist's own data. Never show sample art to a real artist.

| Artist has | Headline | Line under it | Picture |
| --- | --- | --- | --- |
| A release dated after now, with its page (`findUpcomingRelease`) | Fans signed up before release day. | {Title} is out in {N} days. Share its countdown, and people can join your list while they wait. | Their countdown, their cover |
| No upcoming release | Ready before your next release. | Add a release date, and its countdown page is ready to share. | Their own page: photo left, name, address, latest release if there is one |
| No profile yet, or the preview can't load | Ready before your next release. | same as above | No picture. The offer card sits in the centre |

- "Out tomorrow" at 1 day, "out today" on the day. Use the release's own time zone rule from the countdown page, so the two never disagree. Long titles wrap, two lines at most, then cut with an ellipsis.
- The four Pro lines are true only if the code grants them today. Before you render each, prove it with a test against the entitlement registry and the surface that delivers it. If one isn't true for a new buyer on day one, cut that line and say so in the PR:
  - A countdown page before each release: `canAccessFutureReleases`, page renders for a paid creator.
  - The first week of every release / Which music apps people picked: `ReleaseResultsPanel` behind `canAccessAdvancedAnalytics`. It counts taps by music service from launch through day 7.
  - Your list, to keep / Download every email: `canExportContacts` and the subscribers export. If the export leaves some fans out, the line must not say "every".
  - A verified badge / Once we've checked it's you: request path open to paid artists.
- Add no promise about release emails or texts to fans. Paid sending is off.
- One source for the lines (`checkout-copy.ts`), registered in `golden-path-claims.ts`. If PR 29989 (pricing) has merged, share its lines instead of a second copy.
- Terms stay complete: renews monthly, cancel anytime, no partial refunds; the profile stays free after Pro. `proofPending` artists also see: "Your page goes public once we confirm it's you. Paying doesn't skip that check. If we can't, we cancel and refund your first month." The checkout API's `proofTermsShown` still needs these words on screen. Artists whose page is already public, or who have nothing to confirm, never see that paragraph.
- **Price on the page is the price charged.** The page reads the list price, while the API may charge the buyer's locked price (`resolveCheckoutPriceForUser`). Read the lock on the server and show that amount in the price, the button and the terms. Test: an account locked at the earlier price sees and pays the same number; if the lock can't be read, don't show a price we might not charge.

### An existing account that upgrades
Someone who signed up long ago, has a public page and no claim to confirm, must be able to buy with no dead end:
- Every signed-in upgrade button, Billing included, reaches this page (`source=intent`, with `returnTo`), instead of jumping to Stripe or to public pricing. Chat, and the YouTube product, keep their own return paths.
- Free, on the 14-day trial, and trial ended all see the offer. Someone who already pays sees "You're on Jovie Pro." and Continue. Someone who paid before, cancelled and was refunded can buy again: new subscription, never a second charge for a live one, never a portal loop.
- An earlier Not Now, an old plan cookie or a finished onboarding never blocks an explicit press.
- After paying they land on version "already public" below.
- One end-to-end test walks it: old account, public page, no release coming, Billing, this page, checkout, paid, Pro on.

## B. After paying

**`/billing/success`, still to confirm** (drawing 2): "You're on Jovie Pro." / "Confirm it's you, and your page goes public." Progress: Paid, Confirm it's you, Page goes public. The three steps work right here, using the same code, forms and server actions as `/claim/status` (one component, two places, no second implementation):
1. Copy this line, with Copy, then Copied.
2. Paste it in one of your bios: Spotify, Instagram, X, TikTok, Facebook. The rule for places outside Spotify shows only when one of those is picked.
3. The button names the place: "It's In My Instagram Bio".
Only show the receipt line when Stripe confirmed payment: real amount, real renewal date, Billing link. Taxes or a locked price show the true total.

**Already public, or nothing to confirm:** "You're on Jovie Pro." No progress bar. Release coming: "{Title}'s countdown is ready to share." with Open Countdown Page. No release: "Add your next release to get its countdown page." with Add Release, opening the real create flow. Request Badge is the quiet second action.

**While we check** (drawing 3): "We're checking it's you." with the check-by time, 24 hours after proof was sent, in the artist's own time zone ("by 3:40 PM tomorrow"). "Leave the line up until then." Their page below, marked Private for now.
**Late:** "This is taking longer than we said." / "You don't need to do anything. Leave the line up." No new time we can't keep.
**Need a new line:** "We couldn't find it." / plain reason if the reviewer gave one, new line, same three steps. The old code is dead.
**Turned down:** "We couldn't confirm it's you." Use `CLAIM_REJECTION_REFUND_STATUS_MESSAGE` for the real refund state; never say refunded before it is. Email Support.
**Confirmed** (drawing 4): "Your page is public." / "You can take the line out of your bio." See Your Page, Request Badge.
**Payment still settling, declined, session can't be checked:** keep today's logic and words in the new frame. Never ask for a second payment while one may have gone through.

`/claim/status` gets the same screens, so the sidebar card opens what it describes.

**Sidebar card** (drawing 5): replaces `ClaimStatusLink`. 256x72, radius 14, the same shell as the approved What's New card B (`SidebarDockCards`); reuse that component's frame if it is on main, never two widths or corners. Stages: One step left / Confirm it's you / Your page goes public; By {time} / Checking it's you / Leave the line up; We looked / We need a new line / Paste it to finish; We looked / We couldn't confirm it / See what you can do; Confirmed / Your page is public / address, which can be dismissed and stays dismissed. Free artists get it too, so it never mentions Pro. The ring is decoration, the words carry the state.

## Checks
- Unit tests for each version and state, stories for each, visual pictures at 390 and 1440, axe clean. Update the certification files for changed screens.
- Funnel events keep their names; add which version was shown.
- PR body: before and after pictures, which Pro lines were proven and which were cut, and anything not proven. No customer or payment details.
- Tax stays off and separate. No emails sent by this work.
- Run the repo's own preflight and `pnpm pr:open`. If the open-PR limit refuses you, push the branch and retry later; don't go round it. Mark ready when checks pass and let it merge.
