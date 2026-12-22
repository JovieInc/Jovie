"""Which gh invocations only read, so pr_events.run can send them on the read token.

Split out of pr_events.py (size-500); pr_events re-exports both names. Pure: it inspects an
argument list and never runs gh.
"""
from __future__ import annotations

READ_VERBS = {("pr", "view"), ("pr", "list"), ("issue", "list"), ("run", "list"), ("run", "view")}


def gh_read_only(args: list[str]) -> bool:
    """A gh call that only reads: no write verb, no non-GET method, no GraphQL mutation."""
    if len(args) < 3 or args[0] != "gh":
        return False
    if (args[1], args[2]) in READ_VERBS:
        return True
    if args[1] != "api":
        return False
    for flag, value in zip(args, args[1:]):
        if flag in ("-X", "--method") and value.upper() != "GET":
            return False
    if args[2] == "graphql":
        return not any("mutation" in arg for arg in args)
    # A field (-f/-F) without an explicit GET turns gh api into a POST.
    explicit_get = any(f in ("-X", "--method") for f in args)
    return explicit_get or not any(f in ("-f", "-F", "--field", "--raw-field", "--input") for f in args)
