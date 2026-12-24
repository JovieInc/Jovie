export interface ScreenshotImageSize {
  readonly width: number;
  readonly height: number;
}

export interface CaptureBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PaintedBox extends CaptureBox {
  readonly label: string;
}

/** Line boxes and artwork may overhang a crop by this much without a cut. */
const EDGE_SLACK_PX = 4;

const RELEASE_CARD_CONTENT = [
  '[data-testid="profile-pac"] h2',
  '[data-testid="profile-pac"] :text-is("Listen now"), [data-testid="profile-pac"] :text-is("Coming soon")',
] as const;

/** Pages describe these pictures as showing the release and its button. */
export const MUST_SHOW_SELECTORS: Readonly<Record<string, readonly string[]>> =
  {
    'template-profile-live-mobile': RELEASE_CARD_CONTENT,
    'tim-white-profile-live-mobile': RELEASE_CARD_CONTENT,
    'tim-white-profile-presave-mobile': RELEASE_CARD_CONTENT,
    'demo-artist-profile-release-mobile': RELEASE_CARD_CONTENT,
    'demo-artist-profile-upcoming-mobile': RELEASE_CARD_CONTENT,
  };

/** Text and images that a crop edge runs through. */
export function findCutContent(
  boxes: readonly PaintedBox[],
  clip: CaptureBox
): string[] {
  const right = clip.x + clip.width;
  const bottom = clip.y + clip.height;
  return boxes.flatMap(box => {
    const boxRight = box.x + box.width;
    const boxBottom = box.y + box.height;
    const outside =
      box.x >= right - 1 ||
      boxRight <= clip.x + 1 ||
      box.y >= bottom - 1 ||
      boxBottom <= clip.y + 1;
    if (outside) return [];
    const edges = [
      box.y < clip.y - EDGE_SLACK_PX && 'top',
      boxBottom > bottom + EDGE_SLACK_PX && 'bottom',
      box.x < clip.x - EDGE_SLACK_PX && 'left',
      boxRight > right + EDGE_SLACK_PX && 'right',
    ].filter(Boolean);
    return edges.length > 0 ? [`${box.label} (${edges.join(', ')})`] : [];
  });
}

export function isInsideCapture(box: CaptureBox | null, clip: CaptureBox) {
  return (
    box !== null &&
    box.x >= clip.x &&
    box.y >= clip.y &&
    box.x + box.width <= clip.x + clip.width &&
    box.y + box.height <= clip.y + clip.height
  );
}

/** Runs in the page: every painted line of text and image, minus overflow. */
export function readPaintedBoxes(): PaintedBox[] {
  const boxes: PaintedBox[] = [];
  const add = (rect: DOMRect, element: Element, label: string) => {
    let { left, top, right, bottom } = rect;
    for (
      let node: Element | null = element;
      node && node !== document.body;
      node = node.parentElement
    ) {
      const style = getComputedStyle(node);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        Number(style.opacity) === 0
      )
        return;
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
        const box = node.getBoundingClientRect();
        left = Math.max(left, box.left);
        top = Math.max(top, box.top);
        right = Math.min(right, box.right);
        bottom = Math.min(bottom, box.bottom);
      }
      if (style.position === 'fixed') break;
    }
    if (right - left <= 1 || bottom - top <= 1) return;
    boxes.push({
      label,
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    });
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent?.trim();
    const parent = walker.currentNode.parentElement;
    if (!text || !parent || parent.closest('script, style, noscript')) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    for (const rect of range.getClientRects())
      add(rect, parent, `text "${text.slice(0, 40)}"`);
  }
  for (const image of document.images)
    add(image.getBoundingClientRect(), image, `image "${image.alt}"`);
  return boxes;
}
