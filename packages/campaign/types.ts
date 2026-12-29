/** A photo the brand pack allows campaigns to use. `src` is a site-relative or absolute URL. */
export interface PhotoRef {
  readonly id: string;
  readonly src: string;
  readonly alt: string;
}

export interface RecordLine {
  readonly label: string;
  readonly value: string;
}

/** A log entry: one photo or none, a time or none, up to three labeled lines. */
export interface RecordSlide {
  readonly kind: 'record';
  /** Index into the active rotation variant's photos; null shows the empty square. */
  readonly photo: number | null;
  readonly time: string | null;
  readonly lines: readonly RecordLine[];
}

/** Centred text, max three lines. Without `lines` it reads `brief.headline`. */
export interface MessageSlide {
  readonly kind: 'message';
  readonly lines?: readonly string[];
  /** Type size as a share of slide width; defaults to the pack's message size. */
  readonly sizePct?: number;
}

/** Brand-pack controlled. A brief can place it but never set its content. */
export interface EndSlide {
  readonly kind: 'end';
}

export type Slide = RecordSlide | MessageSlide | EndSlide;

/** One subject in the rotation (for example one dog), with its own photos. */
export interface RotationVariant {
  readonly id: string;
  readonly label: string;
  readonly photos: readonly PhotoRef[];
}

export interface PageSection {
  readonly id: string;
  readonly heading: string;
  readonly body: string;
}

export interface CampaignButton {
  readonly label: string;
  readonly hrefKind: string;
}

/** One campaign, one record: strategy, ad slides and page read from here. */
export interface CampaignBrief {
  readonly id: string;
  /** Must equal the brand pack's name. */
  readonly brand: string;
  /** Internal strategy fields. Never rendered. */
  readonly who: string;
  readonly moment: string;
  readonly lost: string;
  readonly opposite: string;
  readonly outcome: string;
  /**
   * The one headline. The final message slide and the page headline both read
   * this field, so editing it changes both.
   */
  readonly headline: readonly string[];
  /** Fact ids the campaign claims. Each must be in the pack's facts. */
  readonly facts: readonly string[];
  readonly slides: readonly Slide[];
  readonly page: { readonly sections: readonly PageSection[] };
  readonly button: CampaignButton;
  readonly rotation: readonly RotationVariant[];
}

export interface FontSpec {
  readonly family: string;
  /** Optional @font-face URL; otherwise the family must already be loaded. */
  readonly src?: string;
  readonly weight?: number;
}

export interface RecordLayoutTokens {
  readonly background: string;
  readonly emptyPhotoColor: string;
  /** Fade from transparent to background, as a share of photo height. */
  readonly fadeStart: number;
  readonly fadeEnd: number;
  /** All remaining values are shares of the 4:5 stage width. */
  readonly timeTop: number;
  readonly timeSize: number;
  readonly timeLetterSpacingEm: number;
  readonly linesTop: number;
  readonly lineGap: number;
  readonly lineSize: number;
  readonly valueOffset: number;
  readonly sideMargin: number;
  readonly labelColor: string;
  readonly valueColor: string;
}

export interface MessageTokens {
  readonly background: string;
  readonly color: string;
  readonly sizePct: number;
  readonly maxSizePct: number;
  readonly maxLines: number;
  readonly lineHeight: number;
  readonly letterSpacingEm: number;
  readonly weight: number;
}

export interface EndSlideRule {
  readonly text: string;
  readonly background: string;
  readonly color: string;
  readonly sizePct: number;
  readonly letterSpacingEm: number;
  readonly weight: number;
}

export interface ClaimViolation {
  readonly rule: string;
  readonly message: string;
}

export interface BrandPack {
  readonly name: string;
  readonly fonts: { readonly display: FontSpec; readonly text: FontSpec };
  /** The one accent colour. */
  readonly accent: string;
  /** Photo ids a brief may use. Empty means no photos are allowed. */
  readonly photoPool: readonly string[];
  readonly button: CampaignButton;
  /** Feature ids the brand can truthfully claim. */
  readonly facts: readonly string[];
  readonly claimsCheck: (text: string) => readonly ClaimViolation[];
  readonly endSlide: EndSlideRule;
  readonly record: RecordLayoutTokens;
  readonly message: MessageTokens;
  readonly maxRecordLines: number;
}
