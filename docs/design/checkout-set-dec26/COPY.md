# Paywall words, final (2026-12-26)

Replaces every headline, line, button and paid-screen sentence in `ORDER.md` and the pictures. Layout, sizes and picture rules stay as approved. Tim asked for this on a call: the paywall must be easy to keep changing, everything on it must be true on Pro, and the YC agent signs off the words. It has, on exactly these. Change a word here and it goes back through that review.

## One place to change it

One typed module owns the whole offer: `lib/billing/offer/paywall.ts` (name yours if a better home exists). It holds every headline version, line, order, button, terms sentence and paid-screen sentence as data. The $20 page, the paid screen, the sidebar card and later pricing render from it and hold no copy of their own.

- Changing words, order, or adding or removing a line is an edit to that one file. No component, layout or story edit. Layout copes with 2 to 6 lines and with longer words.
- Each line names the entitlement that delivers it and its proof test. A test fails the build when the entitlement isn't granted to a new Pro buyer, is also granted to Free, or has no proof. A limit is a comparison: Pro's number must be higher than Free's.
- Numbers and price are read from the registry, the offer facts or the buyer's own data. Typed digits in a line fail.
- One preview (a story is enough) shows every version of the page from the data, so a words change can be looked at before it merges.
- `golden-path-claims.ts` reads from this module, not a second list.

## The $20 page

| Version | When | Headline | Line under it | First on the card |
| --- | --- | --- | --- | --- |
| Emails | 10 or more emails they could download today | {n} fans shared their email. | Download all {n} with Pro. | Emails |
| Taps | fewer than 10, and a release coming or in its first week | See which music app people tap. | Taps on your release page, in the first week of each release. | Taps |
| Badge | everyone else | Get a verified badge. | A person checks it's you, then it shows on your page. | Badge |

`{n}` is the exact number of rows the export would hand over (`buildSubscriberExportRows`: said yes to sharing, confirmed, no opt-out). Never the audience count. If it can't be read, use the next version.

If the badge is already on, or the account can't ask for one, skip that version and that line. If nothing true is left to lead with, lead with Taps.

Card: "Jovie Pro", price a month, button "Get Jovie Pro", then "{price} monthly until you cancel. No partial refunds." {price} is what this buyer will be charged.

Sales tax goes on top of the price (Tim, 2026-12-26). When the tax mode is `added`, that sentence is "{price} monthly plus any sales tax, until you cancel. No partial refunds." When it is off, no tax words show anywhere. Use the helper on branch `codex/jov-9709-sales-tax`; if it isn't on main yet, leave one clearly named place for it and don't wait. {price} stays the pre-tax price. The paid screen shows the total Stripe charged.

Lines:
- Your fans' emails, to keep / Fans who shared and didn't opt out
- Which music app people tap / First week of each release
- A verified badge / Once we've checked it's you
- {Pro limit} AI chat messages a week / Free gets {Free limit}

After the lead line, keep that order.

Private pages only: "Your page goes public once a person confirms it's you. Paying doesn't skip that. If we can't, we cancel and refund your first month."
Everyone: "If you leave Pro, your page stays free and fans can still sign up on it."

## After paying

- Private page: "You're on Jovie Pro." / "Confirm it's you, and your page goes public."
- Public page, with emails to download: "You're on Jovie Pro." / "Download your list, or get your badge next."
- Public page, none yet: "You're on Jovie Pro." / "Get your badge next." With the badge already on: no second line, Open Jovie is the main button.
- Steps: 1 "Copy this line." 2 "Paste it in one of these bios: Spotify, Instagram, X, TikTok, Facebook." with the note "Others need a link from your Spotify page." 3 "Tell us which one."
- After they tell us: "A person checks within 24 hours. Keep the line up until Jovie shows you're confirmed."

## Sidebar card

- Checking: "We're checking it's you."
- Page check passed: "Confirmed. Your page is public."
- Badge check passed: "Confirmed. Your badge is on."
- Page check failed: "We couldn't confirm it's you." then the real refund state. "First month refunded." only once the refund has gone through, and never to someone who hasn't paid.
- Badge check failed: "We couldn't confirm it's you. Check your bio line." only if a bio line is how that check works. If the badge check works another way, say what to do there.

A free artist's page check never mentions the badge or Pro.
