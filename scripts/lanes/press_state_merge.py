"""Three-way merge for the press-state shrink-only ID set."""
from __future__ import annotations

import json

from fix_red_conflict_resolvers import _unique_json_object

PRESS_STATE_BASELINE = "scripts/invariants/art-direction/press-state.baseline.json"
PRESS_STATE_SCHEMA = "jovie.art-direction-press-state/v1"


def resolve_press_state_baseline(repo, sh, revisions=(":1", ":2", ":3")) -> str | None:
    """Keep IDs present in both parents, only if both changed by deletion alone."""
    documents = []
    for rev in revisions:
        blob = sh(["git", "show", f"{rev}:{PRESS_STATE_BASELINE}"], cwd=repo)
        if blob.returncode:
            return None
        try:
            document = json.loads(blob.stdout, object_pairs_hook=_unique_json_object)
        except (ValueError, TypeError):
            return None
        if (not isinstance(document, dict) or document.keys() != {"schema", "ids"}
                or document["schema"] != PRESS_STATE_SCHEMA):
            return None
        ids = document["ids"]
        if not isinstance(ids, list) or not all(isinstance(item, str) and item for item in ids):
            return None
        if len(ids) != len(set(ids)):
            return None
        documents.append(set(ids))
    base, left, right = documents
    if not left <= base or not right <= base:
        return None
    return json.dumps({"schema": PRESS_STATE_SCHEMA, "ids": sorted(left & right)},
                      ensure_ascii=False, indent=2) + "\n"
