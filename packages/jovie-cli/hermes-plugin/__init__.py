"""Jovie for Hermes Agent: one read-only lookup against Jovie's public music resolver."""

from typing import Literal

from hermes_sdk import HttpError, Plugin, ToolCall, ToolError

RESOLVE_URL = "https://jov.ie/api/v1/music/resolve"
# The resolver stops its own work after 45 seconds, so its answer arrives first.
TIMEOUT_SECONDS = 55.0

MESSAGES = {
    "INVALID_INPUT": (
        "Jovie could not use that input. Pass a link, ISRC, UPC or name that matches `kind`. "
        "A track or album name also needs `artist`. Leave `artist` and `territory` out when `kind` is artist."
    ),
    "UNSUPPORTED_INPUT": (
        "Jovie does not support that link. Try a Spotify, Apple Music or Deezer link, an ISRC, a UPC or a name."
    ),
    "RATE_LIMITED": "Jovie's public rate limit was reached. Wait before trying again.",
    "RATE_LIMIT_UNAVAILABLE": "Jovie is temporarily unavailable. Try again in a minute.",
    "UPSTREAM_FAILURE": "A music service Jovie checks did not answer. This does not mean there is no match. Try again.",
    "UPSTREAM_TIMEOUT": "The lookup took too long. This does not mean there is no match. Try again.",
}

plugin = Plugin()


def _failure(code: str, retryable: bool, message: str | None = None, **details: str | int) -> ToolError:
    text = message or MESSAGES.get(code, "Jovie could not complete the lookup.")
    return ToolError(text, {"code": code, "retryable": retryable, **details})


def _is_result(body: object, kind: str) -> bool:
    if not isinstance(body, dict) or body.get("kind") != kind:
        return False
    if not isinstance(body.get("links"), list) or not isinstance(body.get("candidates"), list):
        return False
    status = body.get("status")
    return status in ("resolved", "no_match") or (status == "ambiguous" and bool(body["candidates"]))


@plugin.tool(summary="Resolve an artist, track or album with Jovie", emoji="🎵")
def jovie_resolve_music(
    ctx: ToolCall,
    kind: Literal["artist", "track", "album"],
    input: str,
    artist: str | None = None,
    territory: str | None = None,
) -> object:
    """Look up a music artist, song (track) or album and find its public streaming links, such as
    Spotify, Apple Music or Deezer, and its identifiers.

    `input` is a music link, an ISRC (track), a UPC (album) or a name. A track or album name also
    needs `artist`. `territory` is an optional two-letter country code for tracks and albums.

    Check `status` in the answer. `resolved`: use `links`, and do not add links that are not listed.
    If `degraded` is present, that source's links did not arrive. A recording id already read stays in `mbid`. `unavailable` is any failure
    that is not a timeout or a 429. `timeout` means the lookup exceeded its budget.
    `rate_limited` is HTTP 429, including the one-request-per-second limiter. Missing links
    from that source are not proof they do not exist. `status` stays
    `resolved`. `ambiguous`: show `candidates` to the user and ask which one they mean, then call again
    with that candidate's `url`. Never choose for them. `no_match`: Jovie found nothing. An `error`
    means the lookup failed, not that there is no match.
    """
    payload = {"kind": kind, "input": input}
    if artist is not None:
        payload["artist"] = artist
    if territory is not None:
        payload["territory"] = territory

    try:
        response = ctx.services.http.request(
            "POST",
            RESOLVE_URL,
            headers={"Accept": "application/json"},
            json=payload,
            timeout=TIMEOUT_SECONDS,
        )
    except HttpError as exc:
        return _failure("REQUEST_FAILED", exc.reason == "failed", f"Hermes could not reach Jovie: {exc}")

    try:
        body = response.json()
    except ValueError:
        body = None

    if response.status == 200 and _is_result(body, kind):
        return body

    error = body.get("error") if isinstance(body, dict) else None
    if response.status == 200 and isinstance(body, dict) and body.get("status") == "upstream_error":
        error = {"code": "UPSTREAM_FAILURE", "retryable": True}
    if isinstance(error, dict) and isinstance(error.get("code"), str):
        code, retryable = error["code"], error.get("retryable") is True
    elif response.status == 200:
        return _failure("INVALID_RESPONSE", True, "Jovie returned an answer this plugin could not read.")
    else:
        code, retryable = f"HTTP_{response.status}", response.status == 429 or response.status >= 500
        if response.status == 429:
            code = "RATE_LIMITED"

    retry_after = response.headers.get("retry-after", "")
    if retryable and retry_after.isdecimal():
        return _failure(code, retryable, retry_after_seconds=int(retry_after))
    return _failure(code, retryable)
