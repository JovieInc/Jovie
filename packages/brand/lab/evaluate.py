"""Offline comparison of experimental geometry against the incumbent Jovie assets."""

import argparse
from functools import lru_cache
import hashlib
import html
import io
import json
import os
from pathlib import Path
import random
import subprocess

from PIL import Image, ImageChops, __version__ as pillow_version

BRAND = Path(__file__).resolve().parents[1]
REPO = BRAND.parents[1]
SIZES = (16, 20, 24, 32)
COLORS = ("#08090A", "#F5F4F0")
INCUMBENT = ("incumbent", 0)
CONTROL = ("closed_ring", 0)
LIMITS = {"icon_degrees": 8, "ov_spacing": 24}


def svg(width, height, box, paths, ink):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="{box}" fill="{ink}">{"".join(paths)}</svg>'
    )


def icon(geometry, size, proposal, ink, *, closed=False):
    master = geometry["o"][str(size) if size != 20 else "text"]
    span = master["size"]
    outline = master["ring" if closed or proposal == CONTROL else "mark"]
    rotation = proposal[1] if proposal[0] == "icon_degrees" else 0
    center = span / 2
    return svg(size, size, f"0 0 {span} {span}", [
        f'<path d="{outline}" fill-rule="evenodd" transform="rotate({rotation} {center} {center})"/>'
    ], ink)


def wordmark(geometry, size, proposal, ink, isolated=False):
    master = geometry["wordmark"]["text" if size < 24 else "display"]
    _, _, width, height = master["viewBox"]
    gap = proposal[1] if proposal[0] == "ov_spacing" else 0
    paths = []
    for index, glyph in enumerate(master["glyphs"]):
        # The construction has already placed the path in SVG coordinates.
        offset = f' transform="translate({gap} 0)"' if gap and index >= 2 else ""
        paths.append(f'<path d="{glyph["d"]}"{offset}/>')
    # Fixed scale and canvas for every sibling, with room for a positive shift.
    width += LIMITS["ov_spacing"]
    pixels = round(width * size / height)
    box = f"0 0 {width} {height}"
    if isolated:
        return [svg(pixels, size, box, [path], ink) for path in paths]
    return svg(pixels, size, box, paths, ink)


@lru_cache(maxsize=512)
def alpha(vector):
    png = subprocess.run(
        ["inkscape", "--pipe", "--export-type=png", "--export-filename=-"],
        input=vector.encode(), stdout=subprocess.PIPE, check=True,
    ).stdout
    with Image.open(io.BytesIO(png)) as image:
        return image.convert("RGBA").getchannel("A")


def area(mask):
    return sum(value * count for value, count in enumerate(mask.histogram()))


def score(geometry, proposal, closed):
    rows = []
    digest = hashlib.sha256()
    for size in SIZES:
        mark = alpha(icon(geometry, size, proposal, COLORS[0]))
        glyphs = [alpha(vector) for vector in wordmark(geometry, size, proposal, COLORS[0], isolated=True)]
        for mask in [mark, *glyphs]:
            digest.update(mask.tobytes())
        center = size // 2
        counter = mark.crop((center - 1, center - 1, center + 1, center + 1))
        # Compare transparent area within the same-weight ring. Exclude ink
        # gained outside the control when measuring the opening.
        ring = closed[size]
        if proposal[0] == "icon_degrees":
            ring = alpha(icon(geometry, size, proposal, COLORS[0], closed=True))
        seam = area(ImageChops.subtract(ring, mark))
        overlap = sum(area(ImageChops.darker(a, b)) for a, b in zip(glyphs, glyphs[1:]))
        o, v = (glyph.point(lambda a: 255 if a >= 128 else 0) for glyph in glyphs[1:3])
        gaps = []
        for y in range(size):
            left = o.crop((0, y, o.width, y + 1)).getbbox()
            right = v.crop((0, y, v.width, y + 1)).getbbox()
            if left and right:
                gaps.append(right[0] - left[2])
        if not gaps:
            raise ValueError("o and v have no shared raster rows")
        rows.append((size, area(counter), seam, overlap, min(gaps)))
    return rows, digest.hexdigest()


def judgment(rows, baseline):
    gains = []
    for (_, counter, seam, overlap, gap), (_, old_counter, old_seam, old_overlap, old_gap) in zip(rows, baseline):
        if counter > old_counter:
            return "discard: counter occlusion", 0
        if seam <= 0 or seam < old_seam:
            return "discard: seam regression", 0
        if overlap > old_overlap or gap < old_gap:
            return "discard: glyph clearance regression", 0
        gains.append((seam - old_seam) / 255 + gap - old_gap)
    return ("eligible", sum(gains)) if any(gains) else ("discard: no measured gain", 0)


def hypotheses(path):
    rows = json.loads(path.read_text())
    if not isinstance(rows, list) or not 1 <= len(rows) <= 36:
        raise ValueError("expected 1–36 typed hypotheses before deduplication")
    result = []
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"axis", "delta"}:
            raise ValueError("each hypothesis must contain axis and delta")
        axis, delta = row["axis"], row["delta"]
        if not isinstance(axis, str) or axis not in LIMITS or type(delta) is not int or not 0 < abs(delta) <= LIMITS[axis]:
            raise ValueError("invalid geometry hypothesis")
        result.append((axis, delta))
    return list(dict.fromkeys(result))


def review(geometry, proposals, output):
    shuffled = proposals.copy()
    random.SystemRandom().shuffle(shuffled)
    key = {}
    panels = []
    for index, proposal in enumerate(shuffled, 1):
        label = f"Sample {index}"
        key[label] = proposal
        sections = []
        for ink, background in (COLORS, COLORS[::-1]):
            for size in SIZES:
                sections.append(
                    f'<div style="background:{background};color:{ink};padding:8px">'
                    f'{size} px {icon(geometry, size, proposal, ink)} '
                    f'{wordmark(geometry, size, proposal, ink)}</div>'
                )
        panels.append(f"<section><h2>{html.escape(label)}</h2>{''.join(sections)}</section>")
    (output / "blind-review.html").write_text(
        '<!doctype html><html lang="en"><meta charset="utf-8"><title>Brand comparison</title>'
        '<main style="display:flex;gap:12px;flex-wrap:wrap">' + "".join(panels) + "</main>"
    )
    (output / "review-key.json").write_text(json.dumps(key, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("hypotheses", type=Path)
    parser.add_argument("output", type=Path, help="existing private workspace outside the checkout")
    args = parser.parse_args()
    proposals = hypotheses(args.hypotheses)
    root = args.output.resolve(strict=True)
    if not root.is_dir() or root.is_relative_to(REPO) or root.stat().st_mode & 0o077:
        parser.error("output must be a private directory (mode 0700) outside the checkout")

    os.umask(0o077)
    source = (BRAND / "dist/geometry.json").read_bytes()
    geometry = json.loads(source)
    frozen = {
        "pillow_version": pillow_version,
        "geometry_sha256": hashlib.sha256(source).hexdigest(),
        "evaluator_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "renderer": subprocess.check_output(["inkscape", "--version"], text=True).splitlines()[0],
    }
    first = root / "batch-1"
    if (root / "batch-2").exists():
        parser.error("stop: the two batch slots are exhausted")
    if first.exists():
        prior = json.loads((first / "receipt.json").read_text())
        if prior["frozen"] != frozen or not prior["advanced"]:
            parser.error("stop: frozen inputs differ or the first batch advanced nothing")
        output = root / "batch-2"
    else:
        output = first
    # Reserve the batch before rendering; concurrent runs cannot reuse the slot.
    output.mkdir()
    closed = {size: alpha(icon(geometry, size, CONTROL, COLORS[0])) for size in SIZES}
    baseline, baseline_hash = score(geometry, INCUMBENT, closed)
    control, control_hash = score(geometry, CONTROL, closed)
    if judgment(control, baseline)[0] != "discard: seam regression":
        raise ValueError("closed-ring negative control escaped the seam gate")

    seen = {baseline_hash, control_hash}
    if output != first:
        seen.update(trial["raster_sha256"] for trial in prior["trials"])
    trials = []
    leaders = {}
    for proposal in proposals:
        rows, digest = score(geometry, proposal, closed)
        decision, gain = judgment(rows, baseline) if digest not in seen else ("discard: duplicate raster", 0)
        seen.add(digest)
        trial = dict(proposal=proposal, rows=rows, raster_sha256=digest, decision=decision, gain=gain)
        trials.append(trial)
        axis = proposal[0]
        if gain and (axis not in leaders or gain > leaders[axis]["gain"]):
            leaders[axis] = trial
    advanced = []
    for trial in trials:
        axis = trial["proposal"][0]
        if trial is leaders.get(axis):
            trial["decision"] = "advance to blinded review"
            advanced.append(trial["proposal"])
        elif trial["decision"] == "eligible":
            trial["decision"] = "discard: stronger sibling"

    review(geometry, [INCUMBENT, CONTROL, *advanced], output)
    for index, proposal in enumerate(advanced, 1):
        (output / f"draft-{index}-icon.svg").write_text(icon(geometry, 32, proposal, COLORS[0]))
        (output / f"draft-{index}-wordmark.svg").write_text(wordmark(geometry, 32, proposal, COLORS[0]))
    receipt = dict(frozen=frozen, columns=["size", "counter_ink", "seam_area", "overlap", "ov_gap"],
                   baseline=baseline, closed_ring=control, trials=trials, advanced=advanced, api_spend=0)
    (output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(f"{len(trials)} distinct proposals, {len(advanced)} advanced for review")


if __name__ == "__main__":
    main()
