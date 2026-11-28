# Merch fashion quality bar

Owner: merch pipeline (`apps/web/lib/merch`). Set by Tim, Nov 28 2026.

## The bar

Would someone buy it not knowing the band? That is the ultimate test.

A Jovie shirt should look as good as the fashion graphic tees at the mall
(Express, Guess, Fashion Nova), not look out of place on the Victoria's Secret
PINK or Calvin Klein sites, and pass the Supreme test: "someone's wearing a
Supreme t-shirt, they're wearing a Tim White t-shirt, no one thinks twice."

It does not have to hit the bar every time, but it is what every shirt aims
at.

### Who we design for

A Catholic-school girl from New Jersey, now a college freshman in
Philadelphia, on her first weekend out on South Street. She has never heard of
the band. She is flipping through the souvenir tee rack in a tchotchke shop
between a show and a late slice. The shirt has to sell itself to her in two
seconds.

### Tim's golden examples

| Phrase | Verdict | Why |
|---|---|---|
| Save the Night | Hero | A going-out shirt. Funny; drunk people love it. |
| Take Me Over | Hero | Flirty on a night out. Works, a little less well. |
| Never Say a Word | Skip | Needs context nobody has: "never say a word about what?" |

## How the pipeline holds the bar

### 1. Phrase wearability (`phrase-wearability.ts`)

Every catalog phrase gets a 0 to 100 score and a tier before it can print.

- **Hero** (70+): can be the whole shirt.
- **Support** (45 to 69): works small, or under a graphic, never as the whole
  shirt.
- **Skip** (below 45): never chosen automatically.

Hard skips: release metadata (remix, edit, version, feat., live at, brackets,
" - " suffixes), more than 6 words or 28 characters, no letters, or the artist
name itself. The score rewards imperatives ("save", "take", "don't"), direct
address ("me", "you", "girl") and night-out scene words, and penalises
dangling context words ("word", "about", "it"), withholding openers ("never",
"nothing") and melancholy words. The golden examples are unit tests.

The chat tools and the instant path only ever recommend a non-skip phrase. An
artist can still pick any verified phrase themselves; a skip-tier pick gets
the quieter support looks, and the instant path prints the artist name alone
rather than a phrase nobody would wear.

### 2. Reference library (`reference-library.ts`)

The shelves a Jovie shirt must hold its own on, written as looks a generator
can act on:

| Key | Look | Layout | Minimum tier |
|---|---|---|---|
| going_out_slogan | Oversized stacked condensed capitals (Fashion Nova, PINK) | slogan_stack | hero |
| boardwalk_souvenir | Retro script with a swash, small emblem (souvenir shops) | souvenir_script | hero |
| editorial_minimal | Small italic serif chest print (Calvin Klein, Guess) | editorial_chest | support |
| streetwear_graphic | One bold graphic over heavy capitals (Supreme-tier) | graphic_slogan | support |

Brand names live only in `shelf`, for people. They never reach an image
prompt; the generator gets the look, never a logo or a store's trade dress.

The AI strategies (`design-strategies.ts`) each point at one reference:
Night Icon, Boardwalk Souvenir, Streetwear Graphic, Tattoo Flash, Club Badge
and Editorial Object. Hero-only looks are never offered for a support phrase.

### 3. Real type, composed deterministically (`fashion-print.ts`)

The image model draws the illustration only. The verified phrase is then set
in real fonts (Anton, DM Serif Display Italic, Yellowtail, Inter SemiBold; all
OFL or Apache 2.0, licences beside the files) by `next/og`, and composited
with sharp into a transparent 4500x5400 print file. Before this change the AI
path printed no phrase at all, and the instant path printed template labels
(such as "Signature Uniform" and a "merch series" footer) with the artist name as the hero.

### 4. Automated print check (`print-quality.ts`)

Every print is checked twice and a failing print never reaches a card.

The plan check:

- exactly one phrase, and it is the hero; the artist credit is at most 40% of
  the phrase size;
- no template filler copy (Jovie, merch series, signature uniform, limited
  object, wear the world, creator world, archive piece, live signal, wear the
  sound, artist world);
- a skip-tier phrase never prints; a support-tier phrase never takes a hero
  layout;
- type at least 60px on the print file, inside the chest area;
- type in neutral ink only (bone, ash). Accent colours (ion, ultra, pulse)
  only as rules of 28px or less: a line or an edge, never a filled block;
- the graphic sits inside the chest area and the phrase never overlaps it.

The pixel check on the rendered PNG: transparent ground, no ink outside the
chest area, and ink coverage between 0.4% and 55% of it.

### 5. Honest instant mockups (`artwork.ts`)

The instant tee mockup is drawn at real proportions (a medium tee is about 20
inches across; the 12 inch print area starts about 3 inches under the collar),
so a mockup no longer flatters a print by blowing it up across the torso.

## Taste calls

Taste goes to Tim as a picture-first A or B pick. Each pick becomes a sharper
`look` or a new reference entry, and once there are curated pictures they go
in each reference's `exampleImages`.

## Follow-ons

- A vision taste critic that scores rendered mockups against the references
  before they reach a card.
- Type-only options (slogan stack, editorial chest) on the canonical AI path,
  so a strong phrase can ship without paying for an illustration.
- Tim's A/B picks feeding `exampleImages` and the generator.
- The person-content reviewer rejects phrases with words like "girl", so a
  hero title such as "Supernova Girl" cannot reach the AI path today.
- The same reference-library approach for how Jovie generates website
  content (Tim asked for this; separate work).
