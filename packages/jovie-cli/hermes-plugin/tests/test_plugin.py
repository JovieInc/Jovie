"""Offline tests for the Jovie plugin. The README has the command that runs them."""

import importlib.util
import json
from pathlib import Path

import pytest
from hermes_sdk import HttpError, HttpResponse, ToolError
from hermes_sdk.testing import FakeServices, TestHost
from hermes_sdk.tools import ArgumentError

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("jovie_hermes_plugin", ROOT / "__init__.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

TOOL = "jovie_resolve_music"
EMPTY = {
    "title": None,
    "artist": None,
    "isrc": None,
    "upc": None,
    "mbid": None,
    "links": [],
    "candidates": [],
    "confidence": 0,
    "provenance": {},
    "candidateCount": 0,
}
RESOLVED = {
    **EMPTY,
    "status": "resolved",
    "kind": "track",
    "title": "Karma Police",
    "artist": "Radiohead",
    "isrc": "GBAYE9701274",
    "links": [
        {
            "provider": "deezer",
            "url": "https://www.deezer.com/track/138545995",
            "provenance": "deezer_isrc",
            "confidence": 1,
        }
    ],
    "provenance": {"deezer": "deezer_isrc"},
    "confidence": 1,
    "candidateCount": 1,
}
AMBIGUOUS = {
    **EMPTY,
    "status": "ambiguous",
    "kind": "artist",
    "title": "Phoenix",
    "artist": "Phoenix",
    "candidates": [
        {"title": "Phoenix", "artist": "Phoenix", "url": "https://musicbrainz.org/artist/8d455809-96b3-4bb6-8829-ea4beb580d35"},
        {"title": "Phoenix", "artist": "Phoenix", "url": "https://musicbrainz.org/artist/708cad63-631f-4a77-92fe-c046bb02d0c3"},
    ],
    "candidateCount": 2,
}
NO_MATCH = {**EMPTY, "status": "no_match", "kind": "artist"}


class FakeHttp:
    def __init__(self, answer):
        self.answer = answer
        self.requests = []

    def request(self, method, url, **options):
        self.requests.append((method, url, options))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def reply(status, body, headers=None):
    content = body if isinstance(body, bytes) else json.dumps(body).encode()
    return HttpResponse(status, headers or {}, content)


def failure(status, code, retryable, headers=None):
    return reply(status, {"error": {"code": code, "retryable": retryable}}, headers)


def call(answer, **arguments):
    http = FakeHttp(answer)
    with TestHost(module.plugin, services=FakeServices(http=http)) as host:
        return host.call_tool(TOOL, arguments or {"kind": "artist", "input": "Phoenix"}), http.requests


def test_declares_one_tool_and_nothing_else():
    assert [tool.name for tool in module.plugin.tools] == [TOOL]
    assert not module.plugin.subscriptions
    assert not module.plugin.extensions


def test_resolved_returns_the_answer_and_sends_only_the_arguments():
    result, requests = call(
        reply(200, RESOLVED), kind="track", input="Karma Police", artist="Radiohead", territory="GB"
    )
    assert result == RESOLVED
    assert requests == [
        (
            "POST",
            "https://jov.ie/api/v1/music/resolve",
            {
                "headers": {"Accept": "application/json"},
                "json": {"kind": "track", "input": "Karma Police", "artist": "Radiohead", "territory": "GB"},
                "timeout": 55.0,
            },
        )
    ]


def test_optional_arguments_are_left_out_when_absent():
    _, requests = call(reply(200, NO_MATCH))
    assert requests[0][2]["json"] == {"kind": "artist", "input": "Phoenix"}


def test_degraded_reaches_the_model_unchanged():
    partial = {**RESOLVED, "degraded": [{"source": "musicbrainz", "reason": "timeout"}]}
    result, _ = call(reply(200, partial), kind="track", input="GBAYE9701274")
    assert result == partial


def test_ambiguous_returns_every_candidate_without_choosing():
    result, requests = call(reply(200, AMBIGUOUS))
    assert result == AMBIGUOUS
    assert result["links"] == []
    assert len(requests) == 1


def test_no_match_is_a_result_not_an_error():
    result, _ = call(reply(200, NO_MATCH))
    assert result == NO_MATCH


@pytest.mark.parametrize(
    ("status", "code", "retryable", "words"),
    [
        (400, "INVALID_INPUT", False, "could not use that input"),
        (400, "UNSUPPORTED_INPUT", False, "does not support that link"),
        (429, "RATE_LIMITED", True, "rate limit"),
        (503, "RATE_LIMIT_UNAVAILABLE", True, "temporarily unavailable"),
        (502, "UPSTREAM_FAILURE", True, "does not mean there is no match"),
        (504, "UPSTREAM_TIMEOUT", True, "does not mean there is no match"),
        (403, "FORBIDDEN", False, "could not complete the lookup"),
    ],
)
def test_resolver_failures_are_tool_errors(status, code, retryable, words):
    result, requests = call(failure(status, code, retryable, {"retry-after": "60"} if retryable else None))
    assert isinstance(result, ToolError)
    assert words in result.message
    expected = {"code": code, "retryable": retryable}
    if retryable:
        expected["retry_after_seconds"] = 60
    assert dict(result.details) == expected
    assert len(requests) == 1


def test_upstream_error_status_is_never_a_result():
    result, _ = call(reply(200, {**NO_MATCH, "status": "upstream_error"}))
    assert isinstance(result, ToolError)
    assert dict(result.details) == {"code": "UPSTREAM_FAILURE", "retryable": True}


@pytest.mark.parametrize(
    ("status", "code", "retryable"),
    [(429, "RATE_LIMITED", True), (500, "HTTP_500", True), (403, "HTTP_403", False), (308, "HTTP_308", False)],
)
def test_failures_without_a_resolver_body_are_tool_errors(status, code, retryable):
    result, _ = call(reply(status, b"<html>blocked</html>"))
    assert isinstance(result, ToolError)
    assert dict(result.details) == {"code": code, "retryable": retryable}


@pytest.mark.parametrize(
    "body",
    [
        b"",
        b"<html></html>",
        b"\xff\xfe",
        [],
        {},
        {**NO_MATCH, "status": "maybe"},
        {**NO_MATCH, "kind": "album"},
        {**RESOLVED, "kind": "artist", "links": None},
        {**AMBIGUOUS, "candidates": []},
    ],
)
def test_malformed_answers_are_tool_errors(body):
    result, _ = call(reply(200, body))
    assert isinstance(result, ToolError)
    assert dict(result.details) == {"code": "INVALID_RESPONSE", "retryable": True}


@pytest.mark.parametrize(("reason", "retryable"), [("failed", True), ("refused", False)])
def test_no_network_is_a_tool_error(reason, retryable):
    result, _ = call(HttpError("The request failed (ConnectError)", reason))
    assert isinstance(result, ToolError)
    assert "could not reach Jovie" in result.message
    assert dict(result.details) == {"code": "REQUEST_FAILED", "retryable": retryable}


@pytest.mark.parametrize(
    "arguments",
    [{"input": "Phoenix"}, {"kind": "playlist", "input": "Phoenix"}, {"kind": "artist"}, {"kind": "artist", "input": 7}],
)
def test_invalid_arguments_never_reach_jovie(arguments):
    http = FakeHttp(reply(200, NO_MATCH))
    with TestHost(module.plugin, services=FakeServices(http=http)) as host, pytest.raises(ArgumentError):
        host.call_tool(TOOL, arguments)
    assert http.requests == []
