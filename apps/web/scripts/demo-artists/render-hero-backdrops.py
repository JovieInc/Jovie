"""Out-of-focus feature hero backdrops (JOV-17951).

Each backdrop is the page's own picture, shot as if on an 85 mm lens at f/4
focused on the words and the phone: the background is blurred with a round
disc (not a Gaussian) in linear light, so points of light become clean
discs. The disc diameter on screen is 0.295 x the phone's on-screen width.

The hero draws each file at a fixed multiple of the phone width (80rem
beside the 26.875rem desktop phone, the same ratio beside the 19.875rem
phone below 1024px), so one file keeps the disc at 0.295 x the phone width
on every size. It is stored at half the desktop draw size; blurred images
lose nothing at half size. No tint, filter or blend is applied.

Run: uv run --with numpy --with pillow python apps/web/scripts/demo-artists/render-hero-backdrops.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

ART = Path(__file__).resolve().parents[2] / "public" / "img" / "demo-artists" / "ivo-lindqvist"
OUT = ART / "backdrops"

DISC_PER_PHONE_WIDTH = 0.295
FILE_SCALE = 0.5
QUALITY = 72

# Desktop phone width and the square the hero draws the file at beside it
# (MarketingFeatureHero.css: width = phone width x 2.9767).
PHONE_PX = 430
DISPLAY_PX = 1280

SOURCES = {
    "rainy-window": ART / "rainy-window.webp",
    "night-ferry": ART / "night-ferry.webp",
    "white-building": ART / "white-building.webp",
}


def srgb_to_linear(c: np.ndarray) -> np.ndarray:
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c: np.ndarray) -> np.ndarray:
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def disc_kernel(diameter: float) -> np.ndarray:
    radius = diameter / 2
    size = int(np.ceil(radius)) * 2 + 1
    centre = size // 2
    y, x = np.mgrid[:size, :size] - centre
    # Anti-aliased edge: coverage falls off over one pixel at the rim.
    kernel = np.clip(radius + 0.5 - np.hypot(x, y), 0.0, 1.0)
    return kernel / kernel.sum()


def convolve(channel: np.ndarray, kernel: np.ndarray) -> np.ndarray:
    pad = kernel.shape[0] // 2
    padded = np.pad(channel, pad, mode="reflect")
    shape = (padded.shape[0] + kernel.shape[0] - 1, padded.shape[1] + kernel.shape[1] - 1)
    out = np.fft.irfft2(np.fft.rfft2(padded, shape) * np.fft.rfft2(kernel, shape), shape)
    start = kernel.shape[0] - 1
    return out[start : start + channel.shape[0], start : start + channel.shape[1]][
        : channel.shape[0], : channel.shape[1]
    ]


def render(name: str, source: Path) -> Path:
    file_px = round(DISPLAY_PX * FILE_SCALE)
    disc_px = DISC_PER_PHONE_WIDTH * PHONE_PX * FILE_SCALE
    image = Image.open(source).convert("RGB").resize((file_px, file_px), Image.LANCZOS)
    linear = srgb_to_linear(np.asarray(image, dtype=np.float64) / 255.0)
    kernel = disc_kernel(disc_px)
    blurred = np.stack([convolve(linear[..., i], kernel) for i in range(3)], axis=-1)
    out = Image.fromarray(np.round(linear_to_srgb(blurred) * 255).astype(np.uint8))
    path = OUT / f"{name}.webp"
    out.save(path, "WEBP", quality=QUALITY, method=6)
    sidecar = {
        "schema": "jovie.marketing-image/v1",
        "kind": "demo-artist-art",
        "subject": "abstract",
        "demo": True,
        "source": "derived",
        "derivedFrom": str(source.relative_to(ART.parents[2])),
        "generator": "apps/web/scripts/demo-artists/render-hero-backdrops.py",
        "lens": {
            "disc_per_phone_width": DISC_PER_PHONE_WIDTH,
            "display_per_phone_width": round(DISPLAY_PX / PHONE_PX, 4),
        },
        "note": "Out-of-focus backdrop of the demo page's own picture. Disc blur in linear light; no tint or grade.",
    }
    (OUT / f"{name}.webp.meta.json").write_text(json.dumps(sidecar, indent=2) + "\n")
    return path


# The claim page (/you, /u) sets the white building behind its phone in grey
# with a blue sky. The softness, tint and dimming are baked here because
# marketing CSS may not blur or blend (FS-010). Each file belongs to one hero
# box in apps/web/app/you/claim-you.css, whose backdrop bleeds 24px past every
# side: hero width and height, then how large (x box) and how far down the
# picture is drawn.
CLAIM_HEROES = {
    "claim-hero": (1440, 1030, 1.22, 1.81, 0.65),
    "claim-hero-phone": (390, 865, 2.75, 1.24, 0.20),
}
CLAIM_BLUR_PX = 16
CLAIM_CANVAS = np.array([5, 6, 8]) / 255
CLAIM_BLUE = np.array([0, 0.2987, 0.56])
CLAIM_STRENGTH = 0.49
CLAIM_TINT = 0.65
BLEND_LUMA = np.array([0.3, 0.59, 0.11])


def soften(channel: np.ndarray, sigma: float, axis: int) -> np.ndarray:
    reach = int(3 * sigma) + 1
    x = np.arange(-reach, reach + 1)
    kernel = np.exp(-(x**2) / (2 * sigma**2))
    kernel /= kernel.sum()
    return np.apply_along_axis(
        lambda line: np.convolve(np.pad(line, reach, mode="reflect"), kernel, "valid"),
        axis,
        channel,
    )


def with_luminance(colour: np.ndarray, luminance: np.ndarray) -> np.ndarray:
    """The CSS `color` blend: this colour at that luminance, kept in gamut."""
    light = luminance[..., None]
    out = colour + light - colour @ BLEND_LUMA
    low = out.min(-1, keepdims=True)
    out = np.where(low < 0, light + (out - light) * light / np.maximum(light - low, 1e-9), out)
    high = out.max(-1, keepdims=True)
    return np.where(
        high > 1, light + (out - light) * (1 - light) / np.maximum(high - light, 1e-9), out
    )


def render_claim_hero(name: str) -> Path:
    hero_width, hero_height, wide, tall, drop = CLAIM_HEROES[name]
    box_width, box = hero_width + 48, hero_height + 48
    source = SOURCES["white-building"]
    pixels = np.asarray(Image.open(source).convert("RGB"), dtype=np.float64) / 255
    grey = pixels @ np.array([0.2126, 0.7152, 0.0722])
    rows, columns = grey.shape
    grey = soften(grey, CLAIM_BLUR_PX * columns / (box_width * wide), 1)
    grey = soften(grey, CLAIM_BLUR_PX * rows / (box * tall), 0)
    down = (np.arange(rows) + 0.5) / rows * box * tall - box * (tall - 1) * drop
    across = ((np.arange(columns) + 0.5) / columns - 0.5) * wide * box_width / hero_width
    # The hero's own mask fades the picture; undo it so the tint lands where
    # it is seen.
    at = down / box
    mask = np.clip((at + 0.2) / 1.2 / 0.69, 0.12, 1) * np.clip((0.95 - at) / 0.32, 0.12, 1)
    mask = mask[:, None, None]
    shown = CLAIM_STRENGTH * mask * grey[..., None] + (1 - CLAIM_STRENGTH * mask) * CLAIM_CANVAS
    reach = np.hypot(across[None, :] / 2.5, ((down - 24) / hero_height)[:, None])
    tint = CLAIM_TINT * np.clip((0.64 - reach) / 0.21, 0, 1)[..., None]
    shown = shown * (1 - tint) + with_luminance(CLAIM_BLUE, shown @ BLEND_LUMA) * tint
    baked = np.clip((shown - (1 - mask) * CLAIM_CANVAS) / mask, 0, 1)
    path = OUT / f"{name}.webp"
    Image.fromarray(np.round(baked * 255).astype(np.uint8)).save(
        path, "WEBP", quality=92, method=6
    )
    sidecar = {
        "schema": "jovie.marketing-image/v1",
        "kind": "demo-artist-art",
        "subject": "abstract",
        "demo": True,
        "source": "derived",
        "derivedFrom": str(source.relative_to(ART.parents[2])),
        "generator": "apps/web/scripts/demo-artists/render-hero-backdrops.py",
        "note": "Soft grey backdrop with a blue sky for the claim page hero. Blur, tint and dimming are baked in.",
    }
    path.with_name(f"{name}.webp.meta.json").write_text(json.dumps(sidecar, indent=2) + "\n")
    return path


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, source in SOURCES.items():
        path = render(name, source)
        print(f"{path.relative_to(ART.parents[2])} {path.stat().st_size} B")
    for name in CLAIM_HEROES:
        path = render_claim_hero(name)
        print(f"{path.relative_to(ART.parents[2])} {path.stat().st_size} B")


if __name__ == "__main__":
    main()
