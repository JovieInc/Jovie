# Preflight

Checks a video's words before it ships: spoken transcript, captions,
on-screen text, title and description. Every finding carries a time, a
masked match, a severity per destination and the fixes that clear it.

```bash
pnpm jovie preflight talk.srt --track speech --destination broadcast
pnpm jovie preflight content-projects/<id>            # a Content OS script, timing estimated
pnpm jovie preflight cues.json --fix in.mp4 --out clean.mp4   # bleep flagged speech
```

Exit code 0 passes, 2 means a destination is blocked, 1 is an error.

## What it checks (slice 1)

- **Language:** profanity and sexual language from our own lists in
  `lists.ts`, and slurs from the private offensive-slur rule in JovieInc/Ops
  (`$JOVIE_PRIVATE_DIR/privacy/betterleaks.private.toml`), the same list the
  privacy lint enforces, so no slur sits in this public repo. Without that
  folder the report says slurs were not checked. No vendor list is imported
  and no inclusive-terminology rules ("whitelist" is fine).
- **Privacy:** an email or phone number in a caption or frame blocks; spoken
  aloud it warns. Descriptions are skipped (booking emails belong there).
- **Brand:** a sponsored video needs a visible disclosure (#ad, "paid
  partnership").
- **Copy floor:** the shared `@jovie/copy` harm, legal, platform and privacy
  rules, so videos and pages follow one rule set.

## Evals

`golden.ts` holds labelled hits and near misses (cocktail, Scunthorpe,
shiitake, assess). Every miss or false flag found in use becomes a case
there before its fix lands, and a list change ships only if precision and
recall stay at 1.0.

## Later slices

Audio fingerprinting for copyrighted music, faces and plates in frames, and
running at upload in the post flow.
