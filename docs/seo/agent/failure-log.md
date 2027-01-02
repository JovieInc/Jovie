# SEO/AEO failure log

Record what failed so the next run does not repeat it.

| Date | Page or question | What failed | Fix |
| --- | --- | --- | --- |
| 2027-01-01 | Baseline audit | `/compare/linktree` linked to neither `/compare` nor `/compare/linkfire`; homepage/footer linked no compare pages | JOV-18212 slice 1: footer `/compare`, sibling links on each compare page, inbound ratchet |
| 2027-01-01 | `/brand` | Indexable 200 page missing from sitemap | Added `SITEMAP_PUBLISHED_STANDALONE_PATHS` |
| 2027-01-01 | Compare FAQ pattern | Accordion hid answers from crawlers and quote surfaces | Compare pages use `FaqSection` `disclosure="static"` |
| | | Pages about ourselves ("why we are the best") and long brand stories | Prefer `[person] + [situation]` buyer questions from `question-bank.md` |
| | | Hedging openers ("It depends…") as the whole answer | Lead with the concrete choice for the named situation |
