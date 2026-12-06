# Creator roles, person facts and comp cards

Status: scoped 2026-12-05. Linear parent: see "Creator roles" epic (JOV, label `fleet`).

## Why

Tim, 2026-12-05 (call): models "have stats... height, waist, shoe size", comp
cards they "can display and store in the Jovie profile. And share", each fact
"on request or available", surfaced on the About page and in chat; then actors,
athletes, authors and founders. Not a broad Instagram-style catch-all: a small
set of core creator types. Later on the same call: base it on how Google's
Knowledge Graph models people, store height for everyone and show it where
people care, consider birthdays, and make the desktop profile an SEO entity page
("famous birthdays"-style) while mobile stays link-in-bio.

## Decisions

1. **Roles, not one type.** A profile holds an ordered set of roles
   (`artist`, `model`, `actor`, `athlete`, `author`, `founder`, `podcaster`,
   `creator`). A model who DJs is both. The legacy single `creator_type` stays
   untouched and seeds the initial role set (artist → `[artist]`, podcaster →
   `[podcaster]`, influencer and creator → `[creator]`). This matches JOV-8051's
   "avoid permanent one-role classification".
2. **Facts follow schema.org `Person`.** Every field maps to a schema.org
   property where one exists (`height`, `weight`, `birthDate`, `birthPlace`,
   `nationality`, `knowsLanguage`, `memberOf`, `affiliation`, `alumniOf`,
   `award`, `hasOccupation`, `worksFor`, `founder`). Fields with no schema.org
   property (bust, waist, hips, shoe size) are emitted as
   `additionalProperty` `PropertyValue` entries. That is what lets the public
   JSON-LD speak the Knowledge Graph's language.
3. **One field registry in code** owns every field: key, roles that show it,
   schema.org mapping, value kind, canonical unit, validation, default
   visibility per role. Owner: a new `person-facts` registry module under `apps/web/lib/profile/`
   (slice 1 creates it),
   registered as a domain in `canon/sources-of-truth.json`. UI, JSON-LD,
   llms.txt, MCP and API read it; nothing restates it.
4. **Storage is canonical metric.** Lengths in millimetres (integer), mass in
   grams (integer). Shoe, dress and suit sizes are stored as entered with their
   system (`US`, `UK`, `EU`, `IT`) because cross-system conversion is lossy.
   Display shows the owner's preferred unit first and the other second
   ("5'10" / 178"), like an agency card.
5. **Visibility per fact:** `public`, `on_request`, `private`. Default for every
   new fact is `private` except where the registry's role default says
   otherwise (height `public` for model and athlete; model stats `on_request`).
   Birth date is always `private` by default, with a `month_day_only` option so a
   birthday can show without the year.
6. **Hidden means absent.** A non-public fact never reaches any public surface:
   page HTML, JSON-LD, OG images, llms.txt, `/api/v1/[username]`,
   `/api/mcp/[username]`, the public profile query, the comp card PDF. One
   server function, `getPublicPersonFacts(profileId)`, is the only read path for
   public surfaces, and an eval proves no other path leaks.
7. **On request** creates a `profile_inquiries` row (`kind='intent'`,
   `category='facts_request'`, `context.factKeys`) and shows up where the owner
   already reads inquiries. Granting a request is the owner's act; slice 1
   stops at capture plus owner notification.
8. **Comp cards** are either generated from the owner's approved press photos
   (`profile_photos.photo_type='press'`) plus public stats, or an uploaded agency
   card (PDF or image). Stored as `creator_comp_cards` (profile, role, source
   `generated|uploaded`, photo ids, file url, version). Share URL:
   `/[username]/comp-card`. Print format 5.5 × 8.5 in, two sides.
9. **Seed data is test-only.** Five realistic fixture people (model, actor,
   athlete, author, founder, plus one multi-role model-DJ) go into the test and
   staging seed (`apps/web/tests/seed-test-data.ts`, `scripts/drizzle-seed.ts`).
   Agents never write prod data.
10. **Design is in Pen.** Frames: `profile-about-model`, `comp-card`,
    `settings-creator-stats`, `profile-desktop-entity`
    (`docs/design-system/pen-briefs/`). Figma boards are a stopgap only.

Ship now / Re-evaluate when / Then: visibility defaults above. Re-evaluate when
50 model profiles have set stats. Then flip any default that more than 70% of
owners change.

## Field registry (v1)

All roles (person facts): height, birth_date (with `month_day_only`),
birth_place, hometown (existing `location`), nationality, languages,
representation (agency or management name, role, city, contact link),
alumni_of, awards.

| Role | Unique fields |
|---|---|
| model | bust_chest (owner picks label "Bust" or "Chest"), waist, hips, inseam, dress_size, suit_size, shoe_size, hair_color, eye_color, divisions (fashion, commercial, fitness, parts, plus), mother_agency, boards (agency + city list) |
| actor | playing_age_range, hair_color, eye_color, unions (SAG-AFTRA, Equity, ...), accents, special_skills, vocal_range, reel_url, imdb_url, headshots (press photos) |
| athlete | weight, sport, position, team (`memberOf` SportsTeam), jersey_number, league, dominant_side (hand/foot), college, personal_bests (label + value + date) |
| author | books (title, ISBN, publisher, year, cover), genres, literary_agent, bestseller_lists |
| founder | company (`worksFor`/`founder` Organization: name, url), title, founded_year, press_mentions |

Gender is never inferred. Labels that vary by convention (Bust/Chest) are the
owner's choice.

## Gaps found

Six fictional profiles expose gaps in the v1 registry:

| Fixture | Facts the profile needs beyond v1 |
|---|---|
| Maelle Fenwick, runway model | Availability for fittings and travel, and the sample sizes she can work in for a collection. |
| Ivo Alderwick, screen actor | Casting work regions and local-hire eligibility, neither of which follows from hometown or union membership. |
| Tamsin Caldermere, competitive swimmer | Stroke, race distance and pool course for each best time. A free-text personal-best label cannot reliably distinguish a 100 m short-course result from a long-course result. |
| Rowan Vellamere, novelist | Reading order and series membership for books, and edition formats for each title. |
| Sera Northmere, founder | Previous companies and tenure for each role, including whether the founder is still operating the company. |
| Elin Vossmere, model and DJ | DJ genres, set formats and performance credits organized by role, so a booker can distinguish a club set from modeling work. |

## Slices

1. **Data layer** (no UI): roles column, `creator_person_facts` table, registry,
   units, visibility, `getPublicPersonFacts`, JSON-LD `Person` properties from
   public facts, leak eval, seed fixtures.
2. **Owner editor**: roles chips and per-role facts section in
   `/app/settings/profile` (frame `settings-creator-stats`), plus a Jovie chat
   tool so "set my height to 5'10"" works.
3. **About section + requests**: model stats and comp card on
   `/[username]/about` (frame `profile-about-model`), Request sheet into
   `profile_inquiries`, upload of an existing agency comp card.
4. **Generated comp card**: `/[username]/comp-card` page and PDF from press
   photos (frame `comp-card`); `comp_card` chat entity on the JOV-16601 kind map.
5. **Other roles**: actor, athlete, author, founder sections, pressure-tested
   against the seed fixtures.
6. **Desktop entity page**: frame `profile-desktop-entity`; same URL, mobile
   unchanged.
7. **Demand-aware facts** (closed loop): when Search Console queries for a
   profile ask about height, age or birthday, Jovie suggests making that fact
   public; acceptance rate is the metric.

## Evals

- Leak eval: for every fixture, every non-public fact is absent from every
  public surface listed in decision 6. Any new public surface must be added to
  the eval or the eval fails.
- Unit eval: round-trip of every unit and size system; display strings match a
  committed golden file.
- JSON-LD eval: fixture output validates against schema.org `Person` and
  matches a committed golden file.
- Rejected review outputs become new eval cases (closed loop).
