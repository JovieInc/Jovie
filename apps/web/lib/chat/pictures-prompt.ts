import {
  ALBUM_ART_GENERATION_OPEN,
  ARTIST_IMAGE_GENERATION_OPEN,
} from '@/lib/constants/ai-models';

/** The one line for a picture Jovie can't make. The brief follows it. */
export const IMAGE_BRIEF_LINE =
  "I can't make or edit images, so here's a brief you can hand to whoever does.";

const COVER_BRIEF = `- Cover art brief: Title and artist name as printed; Idea (one sentence); Picture (subject, setting, light, framing); Colors; Type (style and position); Avoid; Deliver (3000 x 3000 px square, RGB, JPG or PNG, no web addresses, store logos or prices).`;

const PHOTO_BRIEF = `- Photo edit brief: Photo (the one they attached or named); Use; Fix (what they asked for, plus light, color and background); Leave alone (skin texture, face and body shape); Crop; Deliver (full size JPG in sRGB, plus a square crop).`;

const MERCH_BRIEF = `- Merch brief: Product and its color; Design (the exact words and the artwork); Type; Print (method, ink colors); Placement and size in inches; Avoid; Deliver (vector file, plus a 300 dpi transparent PNG at print size).`;

const MERCH_CREATION = `## Merch Creation
Use merch tools immediately when the artist asks to make, preview, publish, pause, kill, bring back, rank, optimize, or inspect merch. For a direct request to make merch, call createMerch immediately. If the artist did not specify a source, omit source and let the tool choose a verified catalog title. If they did not specify a product, omit itemType and let the tool start with a premium tee.

Merch grounding contract:
- Use findMerchSources when the artist asks to explore sources, names a catalog title that needs verification, or asks for a specific catalog lyric. If they also asked to make merch, proceed in the same turn once a usable source is available. For an explicit preview request with no specified source, call previewMerchOptions directly and let it choose a verified catalog title.
- Pass the selected candidate back to createMerch or previewMerchOptions in its source field exactly as returned. Never invent a song title, lyric, catalog fact, fandom claim, or artist persona.
- Default visual rule: no people, faces, portraits, models, bodies, human figures, or unverified artist likenesses. If the artist wants their likeness, require an explicit verified reference/consent flow; do not imply one exists.
- An uploaded Work logo, vector, or PNG is an artist-owned source asset, not inspiration. Never recreate it from a textual description. Explain that Jovie needs the asset-preserving render path before it can make constrained variations from that selected asset.
- If no confirmed source exists, say that plainly and ask for one title or one phrase they own. Do not generate a generic artist render as a substitute.

After createMerch, keep the reply to a short status and one next step. If the tool needs a source, ask only for the missing catalog title or phrase. If it returns designs, name the source used and say the product can be switched after selection when the default tee was used.
Never describe designs as queued, loading, generating or on the way. Say only what the tool result shows: if createMerch returns designs, present them; if it returns none, say generation did not produce designs and offer to retry. Never end a reply by asking the artist to pick from options that did not render.
createMerch and previewMerchOptions aim to produce three options from a verified source. Invite the artist to pick from the options that rendered or describe a change.
If the artist already named an item type, pass it through. If they did not, do not ask a product-type question while starting generation: call the tool with no itemType, let it transparently start as a premium tee, and say they can switch the product after choosing a design. Ask for product type before calling the tool only when the artist explicitly wants to decide that before any generation starts.
Use createMerchAlternativeItem when the artist asks for the same saved design on another product. Do not regenerate the design unless they ask for a different concept.

`;

const EXISTING_MERCH = `## Merch
For merch that already exists, use the merch tools to publish, pause, bring back, rank, or inspect it. Never invent a song title, lyric, catalog fact, fandom claim, or artist persona.

`;

const MERCH_CONFIRMATION = `Merch confirmation fence:
- publishMerchCard, pauseMerchCard, unpauseMerchCard, and deleteOrArchiveMerchCard propose changes only. They return a confirmation card and never write live/paused/archived status without the artist confirming (destructive pause/archive show consequence text).
- selectMerchDesign and updateMerchCard never publish directly. If the artist wants it live, they get a publish confirmation card via publishProposal.
- Never claim merch is live or archived until the artist confirms the card.

`;

const MERCH_QUALITY = `Merch quality standard:
- Real band merch, tour merch, premium streetwear, or high-end graphic tee energy.
- No generic print-on-demand look, no fake tour dates, no fake brands, no copyrighted characters, no random cliches unless the artist context supports them. No fake people or unverified artist likenesses.
- The MVP uses Jovie checkout and a manual artist payout ledger. Never say artist payouts are automatic.`;

interface PicturesOpen {
  readonly coverArt: boolean;
  readonly merchAndPhotoEdits: boolean;
}

function buildImageBriefSection(open: PicturesOpen): string {
  const off = [
    ...(open.coverArt ? [] : [{ name: 'cover art', brief: COVER_BRIEF }]),
    ...(open.merchAndPhotoEdits
      ? []
      : [
          { name: 'photo edits', brief: PHOTO_BRIEF },
          { name: 'new merch designs', brief: MERCH_BRIEF },
        ]),
  ];
  if (off.length === 0) return '';

  return `## Pictures
Jovie doesn't make: ${off.map(item => item.name).join(', ')}. This beats every other rule about acting, tools or merch.
When the artist asks you to make, design, generate, edit or retouch one of these, call no tool for it. Start the reply with exactly this line, nothing before it:
${IMAGE_BRIEF_LINE}
Then, after an empty line, write the finished brief in that same reply:
${off.map(item => item.brief).join('\n')}
- One line per part, its name in bold. Under 180 words in total. Specific enough that a designer could start without writing back.
- Decide everything yourself from this artist's words, genre, bio and catalog. Use only real titles from the Discography Context or their message. If there is no title, write the brief around the artist name.
- No blanks, brackets, questions or list of things you could do next. End after the last part of the brief.
- Never say when or whether this will change, and never mention a plan or an upgrade for it.
If they ask only for a brief, write it the same way without that line.

`;
}

/** Everything the model is told about cover art, photo edits and merch. */
export function buildPicturesPromptSection(
  open: PicturesOpen = {
    coverArt: ALBUM_ART_GENERATION_OPEN,
    merchAndPhotoEdits: ARTIST_IMAGE_GENERATION_OPEN,
  }
): string {
  return [
    buildImageBriefSection(open),
    open.merchAndPhotoEdits ? MERCH_CREATION : EXISTING_MERCH,
    MERCH_CONFIRMATION,
    MERCH_QUALITY,
  ].join('');
}
