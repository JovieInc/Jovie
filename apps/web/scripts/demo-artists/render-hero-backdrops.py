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


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, source in SOURCES.items():
        path = render(name, source)
        print(f"{path.relative_to(ART.parents[2])} {path.stat().st_size} B")


if __name__ == "__main__":
    main()
