"""Work claim keys for lane admission and PR publication (JOV-17144).

Marketing and design surfaces are keyed by route and section so unrelated
pages publish in parallel. The homepage composition module is one key; each
other homepage or marketing section component is its own key.
"""
from __future__ import annotations

import re
from pathlib import PurePosixPath

HOMEPAGE_COMPOSITION = "apps/web/components/homepage/HomepageEditorial.tsx"
MARKETING_ROUTE_PAGE = re.compile(r"^apps/web/app/\(marketing\)/([^/]+)/page\.tsx$")
MARKETING_ROUTE_DIR = re.compile(r"^apps/web/app/\(marketing\)/([^/]+)/")
HOME_ROUTE = re.compile(r"^apps/web/app/\(home\)/")
HOMEPAGE_SECTION = re.compile(r"^apps/web/components/homepage/([^/]+)\.tsx$")
MARKETING_SECTION = re.compile(r"^apps/web/components/marketing/([^/]+)\.tsx$")
DESIGN_PREFIXES = (
    "apps/web/app/(marketing)/",
    "apps/web/app/(home)/",
    "apps/web/components/marketing/",
    "apps/web/components/homepage/",
    "apps/web/data/marketing/",
)

CLAIM_MARKER_PREFIX = "<!-- work-claim-key:"
CLAIM_MARKER = re.compile(r"<!-- work-claim-key:([^>]+) -->")


def normalize_path(path: str) -> str:
    raw = str(path or "").strip().replace("\\", "/")
    while raw.startswith("./"):
        raw = raw[2:]
    return raw.lstrip("/")


def keys_for_paths(paths: list[str]) -> list[str]:
    """Ordered unique claim keys implied by repo-relative paths."""
    keys: list[str] = []
    seen: set[str] = set()
    for raw in paths or ():
        path = normalize_path(raw)
        if not path:
            continue
        key = _key_for_path(path)
        if key and key not in seen:
            seen.add(key)
            keys.append(key)
    return keys


def primary_key_for_paths(paths: list[str]) -> str | None:
    keys = keys_for_paths(paths)
    return keys[0] if keys else None


def _key_for_path(path: str) -> str | None:
    if path == HOMEPAGE_COMPOSITION or HOME_ROUTE.match(path):
        return "marketing:home:composition"
    match = MARKETING_ROUTE_PAGE.match(path)
    if match:
        return f"marketing:route:{match.group(1)}"
    match = HOMEPAGE_SECTION.match(path)
    if match:
        name = match.group(1)
        if path == HOMEPAGE_COMPOSITION:
            return "marketing:home:composition"
        return f"marketing:home:section:{name}"
    match = MARKETING_SECTION.match(path)
    if match:
        return f"marketing:section:{match.group(1)}"
    match = MARKETING_ROUTE_DIR.match(path)
    if match:
        return f"marketing:route:{match.group(1)}"
    if any(path.startswith(prefix) for prefix in DESIGN_PREFIXES):
        parts = PurePosixPath(path).parts
        return f"marketing:path:{':'.join(parts[-3:])}" if len(parts) >= 3 else f"marketing:path:{path}"
    return None


def is_marketing_surface_path(path: str) -> bool:
    path = normalize_path(path)
    return bool(path and any(path.startswith(prefix) for prefix in DESIGN_PREFIXES))


def issue_claim_key(row: dict, *, files: list[str] | None = None) -> str:
    """Claim key for a Linear mirror row or issue dict."""
    declared = keys_for_paths(list(files or ()))
    if declared:
        return declared[0]
    text = f"{row.get('title') or ''}\n{row.get('description') or ''}"
    for match in CLAIM_MARKER.finditer(text):
        return match.group(1).strip()
    labels = {str(label).strip().lower() for label in row.get("labels") or ()}
    title = str(row.get("title") or "").lower()
    if "homepage" in title or "stream:homepage-lander" in labels:
        return "marketing:home:composition"
    if "priority:marketing" in labels or "area:marketing" in labels:
        slug = re.search(r"\b(?:/|route\s+)([a-z0-9-]+)\b", title)
        if slug:
            return f"marketing:route:{slug.group(1)}"
        return "marketing:home:composition"
    ident = str(row.get("identifier") or row.get("id") or "unknown")
    return f"issue:{ident}"


def marker_for_key(key: str) -> str:
    safe = str(key or "").strip()
    return f"{CLAIM_MARKER_PREFIX}{safe} -->" if safe else ""