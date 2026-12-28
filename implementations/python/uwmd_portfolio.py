"""Portfolio and relationship sidecars (Protocol Part XV), written from the text.

Read-only: a profile is validated and reported, never rewritten, and every
unknown field, entity type and edge type is retained. Where the text leaves a
choice open, the reading taken is stated beside the code as a reading.
"""

PORTFOLIO_VERSION = "1.0"
ENTITY_TYPES = ("property", "deal", "borrower", "loan", "document")

# The edge registry. Part XV points at "the section V registry", but the
# Protocol prints no table; these rows are RFC 0018 section 5's. Each entity
# row is (from kind, to kind), None meaning any. The two shared rows are
# written there as one cell per layer; the entity halves are read as
# borrower -> loan and document -> any.
EDGE_TYPES = {
    "owns": {"entity": ("borrower", "property")},
    "borrows_against": {"entity": ("borrower", "property")},
    "secures": {"entity": ("property", "loan")},
    "related_to": {"entity": (None, None)},
    "abstracts": {"member": None},
    "amends": {"member": None},
    "supersedes": {"member": None},
    "contributes_to": {"member": None},
    "guarantees": {"entity": ("borrower", "loan"), "member": None},
    "supports": {"entity": ("document", None), "member": None},
}


def _text(value):
    return isinstance(value, str) and bool(value)


def _issue(code, message, pointer):
    return {"code": code, "severity": "error", "message": message, "pointer": pointer}


def uninterpreted_portfolio_types(profile):
    """Extension types, in first-seen order: preserved and reportable, never refused."""
    found = {"entity_types": [], "edge_types": []}
    if not isinstance(profile, dict):
        return found
    for key, known, name in (("entities", ENTITY_TYPES, "entity_types"), ("edges", EDGE_TYPES, "edge_types")):
        items = profile.get(key)
        for item in items if isinstance(items, list) else ():
            kind = item.get("type") if isinstance(item, dict) else None
            if _text(kind) and kind not in known and kind not in found[name]:
                found[name].append(kind)
    return found


def validate_portfolio_profile(profile):
    """Part XV.1 and XV.2. Every finding is reported; none stops the others.

    PORT-006 to PORT-011 are the codes the text attaches to a rule. The
    registered PORT-001 to PORT-005 have no stated trigger; they are used here
    for the five shape rules that carry no code in the text, in the order the
    text states those rules.
    """
    issues = []
    if not isinstance(profile, dict):
        return _result([_issue("PORT-001", "A portfolio profile must be a JSON object.", "")], profile)
    if profile.get("portfolio_version") != PORTFOLIO_VERSION:
        issues.append(_issue("PORT-002", "portfolio_version must be \"1.0\".", "/portfolio_version"))
    entities, edges = profile.get("entities"), profile.get("edges")
    if not isinstance(entities, list):
        issues.append(_issue("PORT-003", "entities must be an array.", "/entities"))
        entities = []
    if not isinstance(edges, list):
        issues.append(_issue("PORT-004", "edges must be an array.", "/edges"))
        edges = []
    seen, kinds = set(), {}
    for index, entity in enumerate(entities):
        pointer = "/entities/" + str(index)
        if not isinstance(entity, dict):
            issues.append(_issue("PORT-005", "An entity must be an object with id and type.", pointer))
            continue
        _identity(entity, seen, issues, pointer)
        if not _text(entity.get("type")):
            issues.append(_issue("PORT-005", "An entity must have a non-empty type.", pointer + "/type"))
        elif _text(entity.get("id")):
            kinds.setdefault(entity["id"], entity["type"])
    for index, edge in enumerate(edges):
        pointer = "/edges/" + str(index)
        if not isinstance(edge, dict):
            issues.append(_issue("PORT-007", "An edge must be an object with id, type, from and to.", pointer))
            continue
        _identity(edge, seen, issues, pointer)
        missing = [name for name in ("type", "from", "to") if not _text(edge.get(name))]
        if missing:
            issues.append(_issue("PORT-007", "An edge must have non-empty " + ", ".join(missing) + ".", pointer))
        provenance = edge.get("provenance")
        if not isinstance(provenance, list) or not provenance:
            issues.append(_issue("PORT-009", "An edge must carry a non-empty provenance array.", pointer + "/provenance"))
        else:
            for position, entry in enumerate(provenance):
                if not isinstance(entry, dict) or not _text(entry.get("source")):
                    issues.append(_issue("PORT-009", "A provenance entry must name a source.",
                                         pointer + "/provenance/" + str(position)))
        resolved = True
        for name in ("from", "to"):
            if _text(edge.get(name)) and edge[name] not in kinds:
                resolved = False
                issues.append(_issue("PORT-008", name + " does not resolve to an entity in this profile.", pointer + "/" + name))
        registered = EDGE_TYPES.get(edge.get("type")) if _text(edge.get("type")) else None
        if registered is None:
            continue  # An unknown type is preserved, not refused.
        if "entity" not in registered:
            issues.append(_issue("PORT-010", edge["type"] + " is not valid on the entity layer.", pointer + "/type"))
            continue
        if not resolved:
            continue
        for name, required in zip(("from", "to"), registered["entity"]):
            actual = kinds.get(edge.get(name)) if _text(edge.get(name)) else None
            # Checked only for a registered entity type; an extension type is
            # outside the constraint's vocabulary.
            if required is not None and actual in ENTITY_TYPES and actual != required:
                issues.append(_issue("PORT-011", edge["type"] + " requires its " + name + " endpoint to be a "
                                     + required + ", not a " + actual + ".", pointer + "/" + name))
    return _result(issues, profile)


def _identity(item, seen, issues, pointer):
    identity = item.get("id")
    if not _text(identity):
        issues.append(_issue("PORT-006", "id must be a non-empty string.", pointer + "/id"))
    elif identity in seen:
        issues.append(_issue("PORT-006", "id " + identity + " is not unique within the profile.", pointer + "/id"))
    else:
        seen.add(identity)


def _result(issues, profile):
    return {"valid": not issues, "issues": issues, "uninterpreted": uninterpreted_portfolio_types(profile)}


def project_package_links_to_entity_edges(manifest):
    """RFC 0018 section 5: the explicit, one-directional projection.

    Read as: a link is projected when its type is registered on both layers
    (the "declared projection" of the shared types). The synthesized provenance
    names the package and both member ids; the text fixes no field layout, so
    the package is the `source` and the members are the `locator`.
    """
    package = manifest.get("package_id")
    edges = []
    for link in manifest.get("links") or ():
        registered = EDGE_TYPES.get(link.get("type")) if isinstance(link, dict) and _text(link.get("type")) else None
        if registered and "entity" in registered and "member" in registered:
            edges.append({"type": link["type"], "from": link["from"], "to": link["to"],
                          "provenance": [{"source": package,
                                          "locator": "members " + link["from"] + " -> " + link["to"]}]})
    return edges


def entity_edges_to_portfolio_edges(edges):
    """Add the profile-unique id an edge needs to travel in a sidecar.

    The text says "generated ids" and no scheme; ordinal ids are used here.
    """
    return [{"id": "edge:" + str(index), **edge} for index, edge in enumerate(edges, 1)]
