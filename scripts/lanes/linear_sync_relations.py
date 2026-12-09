"""BlockedBy relation helpers for the Linear mirror and outbox (JOV-17145)."""
from __future__ import annotations

RELATIONS_GRAPHQL = ("relations(first:15){pageInfo{hasNextPage} nodes{id type relatedIssue{id identifier state{name type}}}} "
                     "inverseRelations(first:15){pageInfo{hasNextPage} nodes{id type issue{id identifier state{name type}}}}")
RELATION_CREATE = ("mutation($issueId:String!,$relatedIssueId:String!,$type:IssueRelationType!)"
                   "{relationCreate(input:{issueId:$issueId,relatedIssueId:$relatedIssueId,type:$type}){success}}")
ISSUE_IDENT_QUERY = "query($filter:IssueFilter!){issues(first:1,filter:$filter){nodes{id identifier}}}"


def mirror_blocked_by_fields(node: dict) -> dict:
    blocked_by, blocked_relations = [], []
    relations = node.get("relations") or {}
    inverse = node.get("inverseRelations") or {}
    rel_complete = (relations.get("pageInfo") or {}).get("hasNextPage") is False
    inv_complete = (inverse.get("pageInfo") or {}).get("hasNextPage") is False
    for edge in relations.get("nodes") or []:
        if not isinstance(edge, dict) or edge.get("type") not in {"blocked_by", "blockedBy"}:
            continue
        related = edge.get("relatedIssue") or {}
        ident = related.get("identifier")
        if isinstance(ident, str) and isinstance(edge.get("id"), str):
            blocked_by.append(ident)
            blocked_relations.append({"relationId": edge["id"], "identifier": ident,
                                      "state": (related.get("state") or {}).get("name")})
    for edge in inverse.get("nodes") or []:
        if not isinstance(edge, dict) or edge.get("type") != "blocks":
            continue
        related = edge.get("issue") or {}
        ident = related.get("identifier")
        if isinstance(ident, str) and isinstance(edge.get("id"), str):
            blocked_by.append(ident)
            blocked_relations.append({"relationId": edge["id"], "identifier": ident,
                                      "state": (related.get("state") or {}).get("name")})
    return {"blockedBy": sorted(set(blocked_by)), "blockedByRelations": blocked_relations,
            "blockedByComplete": rel_complete and inv_complete}


def issue_uuid(linear, identifier: str) -> str | None:
    team, number = (identifier or "").split("-", 1)
    if not team or not number.isdigit():
        return None
    nodes = ((linear.gql(ISSUE_IDENT_QUERY, {"filter": {"team": {"key": {"eq": team.upper()}},
                                                         "number": {"eq": int(number)}}}) or {})
             .get("issues") or {}).get("nodes") or []
    return nodes[0]["id"] if nodes and isinstance(nodes[0], dict) else None


def ensure_blocked_by(linear, issue_id: str, identifiers: list[str]) -> None:
    for ident in sorted({item for item in identifiers if isinstance(item, str) and "-" in item}):
        related = issue_uuid(linear, ident)
        if not related or related == issue_id:
            continue
        result = (linear.gql(RELATION_CREATE, {"issueId": issue_id, "relatedIssueId": related, "type": "blocked_by"})
                  or {}).get("relationCreate") or {}
        if result.get("success") is not True:
            raise RuntimeError(f"blocked_by relation not confirmed for {ident}")