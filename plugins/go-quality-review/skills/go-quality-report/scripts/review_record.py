"""Validate v1 and v2 review records and project them into grading ledgers."""

import json
import re

from grade import assess, calculate


TOPICS = {
    "go-architecture-and-design": "Architecture & Design",
    "go-code-quality-and-idioms": "Code Quality & Go Idioms",
    "go-correctness-and-compatibility": "Correctness & Compatibility",
    "go-testing": "Testing",
    "go-security": "Security",
    "go-observability-and-resilience": "Observability & Resilience",
    "go-performance-and-resource-management": "Performance & Resource Management",
    "go-dependencies-and-reproducibility": "Dependencies & Reproducibility",
    "go-deployment-and-operations": "Deployment & Operations",
}
SEVERITIES = ("critical", "major", "moderate", "minor")
DIMENSIONS = ("Clarity", "Change locality", "Cohesion and boundaries", "Abstraction cost",
              "Rule ownership", "Testability", "Complexity hotspots")


def fields(value, required, optional=()):
    if not isinstance(value, dict):
        raise ValueError("expected an object")
    missing = set(required) - value.keys()
    extra = value.keys() - set(required) - set(optional)
    if missing or extra:
        raise ValueError(f"missing fields {sorted(missing)}; unknown fields {sorted(extra)}")


def text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("expected nonempty text")
    return value


def choice(value, allowed):
    if not isinstance(value, str) or value not in allowed:
        raise ValueError(f"expected one of {tuple(allowed)}, got {value!r}")


def array(value, nonempty=False):
    if not isinstance(value, list) or (nonempty and not value):
        raise ValueError("expected " + ("a nonempty" if nonempty else "an") + " array")
    return value


def unique(values):
    for value in values:
        text(value)
    if len(set(values)) != len(values):
        raise ValueError("duplicate identifier or reference")


def rows(value, id_key="id", pattern=None, nonempty=False):
    result = array(value, nonempty)
    ids = []
    for row in result:
        if not isinstance(row, dict):
            raise ValueError("expected object rows")
        identifier = text(row.get(id_key))
        if pattern and not re.fullmatch(pattern, identifier):
            raise ValueError(f"invalid {id_key}: {identifier}")
        ids.append(identifier)
    unique(ids)
    return result


def evidence(value):
    for item in array(value, nonempty=True):
        fields(item, ("kind", "reference", "text"))
        choice(item["kind"], ("inspected", "executed", "supplied"))
        text(item["reference"])
        text(item["text"])


def topic_refs(value, available):
    unique(array(value, nonempty=True))
    for topic in value:
        choice(topic, available)


def load(path):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError(f"duplicate JSON key: {key}")
            result[key] = value
        return result

    def constant(value):
        raise ValueError(f"invalid JSON constant: {value}")

    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=pairs, parse_constant=constant)


def validate(data):
    fields(data, ("version", "report", "mode", "scope", "rationale", "topics", "findings", "decisions",
                  "strengths", "safeguards", "checks", "limits"), ("maintainability",))
    if type(data["version"]) is not int or data["version"] not in (1, 2):
        raise ValueError("unsupported review record version; expected 1 or 2")
    current = data["version"] == 2
    choice(data["report"], ("overall", *TOPICS))
    choice(data["mode"], ("changeset", "code-area"))
    text(data["scope"])
    text(data["rationale"])
    topics = rows(data["topics"], nonempty=True)
    available = {t["id"] for t in topics}
    if data["report"] == "overall" and available != set(TOPICS):
        raise ValueError("overall reports require all nine topics, including justified not_applicable topics")
    if data["report"] != "overall" and available != {data["report"]}:
        raise ValueError("standalone records require exactly their named topic")
    applicable = set()
    for topic in topics:
        fields(topic, ("id", "rationale", "coverage", "cards"))
        choice(topic["id"], TOPICS)
        text(topic["rationale"])
        for card in array(topic["cards"]):
            text(card)
        for item in rows(topic["coverage"], nonempty=True):
            fields(item, ("id", "status", "reason"))
            choice(item["status"], ("complete", "not_applicable", "pending", "partial", "unavailable"))
            text(item["reason"])
            if item["status"] != "not_applicable":
                applicable.add(topic["id"])
    sources = []
    findings = rows(data["findings"], pattern=r"F[1-9]\d*")
    for finding in findings:
        fields(finding, ("id", "title", "cause", "status", "trigger", "evidence", "analysis", "assessments",
                         "owner", "correction", "verification", "sources"), ("release",) if current else ())
        for key in ("title", "cause", "trigger", "analysis", "owner", "correction", "verification"):
            text(finding[key])
        choice(finding["status"], ("introduced", "worsened", "existing-in-scope"))
        if data["mode"] == "changeset" and finding["status"] == "existing-in-scope":
            raise ValueError(f"{finding['id']}: unchanged debt cannot count in a changeset")
        evidence(finding["evidence"])
        sources.extend(array(finding["sources"], nonempty=True))
        for assessment in rows(finding["assessments"], id_key="topic", nonempty=True):
            fields(assessment, ("topic", "severity", "consequence"), ("systemic", "reach"))
            choice(assessment["topic"], applicable)
            choice(assessment["severity"], SEVERITIES)
            text(assessment["consequence"])
            systemic = assessment.get("systemic", False)
            if type(systemic) is not bool or (systemic and assessment["severity"] != "major"):
                raise ValueError("systemic must be boolean and only applies to major")
            if systemic or assessment["severity"] == "critical":
                text(assessment.get("reach"))
            elif "reach" in assessment:
                text(assessment["reach"])
        if current and (severity(finding, "overall") in ("major", "critical") or "release" in finding):
            text(finding.get("release"))
    unique(sources)
    by_id = {f["id"]: f for f in findings}
    for decision in rows(data["decisions"], pattern=r"D[1-9]\d*"):
        fields(decision, ("id", "title", "disposition", "topics", "reason", "evidence"), ("finding_id",))
        choice(decision["disposition"], ("rejected", "unresolved", "merged", "related"))
        topic_refs(decision["topics"], TOPICS if decision["disposition"] == "related" else available)
        text(decision["title"])
        text(decision["reason"])
        evidence(decision["evidence"])
        if decision["disposition"] == "merged":
            target = decision.get("finding_id")
            choice(target, by_id)
            if not set(decision["topics"]) <= {a["topic"] for a in by_id[target]["assessments"]}:
                raise ValueError("merged decision topics must be covered by its canonical finding")
        elif "finding_id" in decision:
            raise ValueError("only merged decisions reference a finding_id")
        if decision["disposition"] == "unresolved" and not set(decision["topics"]) <= applicable:
            raise ValueError("unresolved material evidence conflicts with not_applicable coverage")
    for strength in rows(data["strengths"], pattern=r"G[1-9]\d*"):
        fields(strength, ("id", "topics", "description", "evidence"), ("exceptional",) if current else ())
        if type(strength.get("exceptional", False)) is not bool:
            raise ValueError("exceptional must be boolean")
        topic_refs(strength["topics"], applicable)
        text(strength["description"])
        evidence(strength["evidence"])
    for safeguard in rows(data["safeguards"], pattern=r"S[1-9]\d*"):
        fields(safeguard, ("id", "topics", "risk", "evidence", "nonroutine"))
        topic_refs(safeguard["topics"], applicable)
        text(safeguard["risk"])
        evidence(safeguard["evidence"])
        if type(safeguard["nonroutine"]) is not bool:
            raise ValueError("nonroutine must be boolean")
    for check in array(data["checks"]):
        fields(check, ("kind", "command", "result"))
        choice(check["kind"], ("executed", "supplied", "not_run"))
        text(check["command"])
        text(check["result"])
    for limit in array(data["limits"]):
        text(limit)
    if data["report"] == "overall" or "maintainability" in data:
        profile = data.get("maintainability")
        fields(profile, ("rows", "cleanliness", "structure", "extensibility"), ("impact",) if current else ())
        if "impact" in profile:
            choice(profile["impact"], ("local", "systemic", "widespread", "fundamental"))
        dimensions = rows(profile["rows"], id_key="dimension")
        if {d["dimension"] for d in dimensions} != set(DIMENSIONS):
            raise ValueError("maintainability requires all seven dimensions")
        if "impact" in profile and not any(r.get("rating") == "Weak" for r in dimensions):
            raise ValueError("impact requires a Weak dimension")
        ratings = ("Weak", "Adequate", "Strong", "Not demonstrated")
        if current:
            ratings += ("Not applicable", "Exceptional")
        for row in dimensions:
            fields(row, ("dimension", "rating", "confidence", "evidence", "limits"))
            choice(row["rating"], ratings)
            if row["rating"] == "Exceptional" and row["confidence"] != "High":
                raise ValueError("Exceptional requires High confidence")
            choice(row["confidence"], ("High", "Medium", "Low"))
            text(row["evidence"])
            text(row["limits"])
        for key in ("cleanliness", "structure", "extensibility"):
            text(profile[key])


def assessments(finding, topic):
    return [a for a in finding["assessments"] if topic == "overall" or a["topic"] == topic]


def severity(finding, topic):
    return min((a["severity"] for a in assessments(finding, topic)), key=SEVERITIES.index)


def evidence_text(items):
    return "; ".join(f"{e['kind']}: {e['reference']} — {e['text']}" for e in items)


def comparison_rows(prior, current, reconciliation):
    """Validate the reviewer-authored crosswalk and project each audit's findings in record order."""
    if current["report"] != "overall" or current["mode"] != "code-area":
        raise ValueError("current comparison record must be an overall code-area audit")
    if isinstance(prior, dict) and "version" in prior:
        validate(prior)
        if prior["report"] != "overall" or prior["mode"] != "code-area":
            raise ValueError("prior comparison record must be an overall code-area audit")
    else:
        fields(prior, ("scope", "findings"))
        text(prior["scope"])
        for finding in rows(prior["findings"], pattern=r"[A-Za-z0-9._-]+"):
            fields(finding, ("id", "title"))
            text(finding["title"])

    modern = current["version"] == 2
    fields(reconciliation, ("prior", "current"), ("trend",) if modern else ())
    if "trend" in reconciliation:
        trend = reconciliation["trend"]
        fields(trend, ("status", "evidence"))
        choice(trend["status"], ("Stable", "Improved", "Declined", "Mixed", "Reassessed", "Incomparable"))
        text(trend["evidence"])
        if trend["status"] != "Incomparable" and "maintainability" not in prior:
            raise ValueError("a trend requires the prior profile")
        if trend["status"] != "Incomparable" and any(
                row["rating"] == "Not demonstrated" or
                (row["rating"] != "Not applicable" and row["confidence"] == "Low")
                for record in (prior, current) for row in record["maintainability"]["rows"]):
            raise ValueError("a trend requires assessed dimensions")
        if trend["status"] != "Incomparable":
            before, after = ({r["dimension"]: r["rating"] for r in record["maintainability"]["rows"]
                              if r["rating"] != "Not applicable"} for record in (prior, current))
            if not before or before.keys() != after.keys():
                raise ValueError("a trend requires matching applicable dimensions")
            if trend["status"] == "Stable" and before != after:
                raise ValueError("changed ratings require a trend explanation or reassessment")
            scale = ("Weak", "Adequate", "Strong", "Exceptional")
            deltas = [scale.index(after[name]) - scale.index(before[name]) for name in before]
            if (trend["status"] == "Improved" and max(deltas) <= 0 and min(deltas) < 0 or
                    trend["status"] == "Declined" and min(deltas) >= 0 and max(deltas) > 0):
                raise ValueError("trend contradicts the direction of the rating changes")

    def side(name, findings, classification, allowed, links):
        entries = {}
        edges = set()
        for item in rows(reconciliation[name]):
            fields(item, ("id", classification, links, "evidence"),
                   ("regression",) if modern and name == "current" else ())
            if "regression" in item:
                if type(item["regression"]) is not bool or item.get("origin") not in (
                        "fix_consequence", "new_feature", "other_change"):
                    raise ValueError("regression requires a boolean and an established new origin")
            choice(item[classification], allowed)
            text(item["evidence"])
            unique(array(item[links]))
            entries[item["id"]] = item
            edges.update((item["id"], ref) for ref in item[links])
        expected = {f["id"] for f in findings}
        if expected != entries.keys():
            raise ValueError(f"{name} reconciliation: missing IDs {sorted(expected - entries.keys())}; "
                             f"unknown IDs {sorted(entries.keys() - expected)}")
        result = []
        for finding in findings:
            item = entries[finding["id"]]
            result.append((finding["id"], finding["title"], item[classification].replace("_", " "),
                           ", ".join(item[links]) or "—", item["evidence"]))
        return result, edges

    prior_rows, prior_edges = side("prior", prior["findings"], "disposition",
                                   ("fixed_in_source", "shipped", "still_open", "reclassified", "superseded", "unverified"), "current_ids")
    current_rows, current_edges = side("current", current["findings"], "origin",
                                       ("carried_forward", "fix_consequence", "new_feature", "other_change",
                                        "pre_existing", "unknown"), "prior_ids")
    if prior_edges != {(old, new) for new, old in current_edges}:
        raise ValueError("prior/current links must reference existing IDs and agree in both directions")
    dispositions = {item["id"]: item["disposition"] for item in reconciliation["prior"]}
    for item in reconciliation["current"]:
        origin, links = item["origin"], item["prior_ids"]
        if origin == "carried_forward":
            if not links:
                raise ValueError(f"{item['id']}: carried_forward requires a linked prior finding")
            for ref in links:
                if dispositions[ref] != "still_open":
                    raise ValueError(f"{item['id']}: carried_forward conflicts with {ref} ({dispositions[ref]})")
        elif links and origin != "fix_consequence":
            raise ValueError(f"{item['id']}: {origin} cannot link prior findings")
    return prior_rows, current_rows


def project(data, topic):
    """Project validated canonical causes; never add together card counts or grades."""
    selected = [t for t in data["topics"] if topic == "overall" or t["id"] == topic]
    if not selected:
        raise ValueError(f"topic is absent from the record: {topic}")
    coverage = [{**c, "id": t["id"] + "/" + c["id"]} for t in selected for c in t["coverage"]]
    decisions = [d for d in data["decisions"] if topic == "overall" or topic in d["topics"]]
    coverage.extend({"id": "unresolved/" + d["id"], "status": "partial", "reason": d["reason"]}
                    for d in decisions if d["disposition"] == "unresolved")
    findings = []
    for finding in data["findings"]:
        scoped = assessments(finding, topic)
        if not scoped:
            continue
        level = severity(finding, topic)
        strongest = [a for a in scoped if a["severity"] == level]
        findings.append({"id": finding["id"], "severity": level, "cause": finding["cause"],
                         "evidence": evidence_text(finding["evidence"]), "correction": finding["correction"],
                         "systemic": any(a.get("systemic", False) for a in strongest),
                         "reach": "; ".join(a["reach"] for a in strongest if "reach" in a)})
    ledger = {"scope": data["scope"], "coverage": coverage, "findings": findings}
    for key in ("strengths", "safeguards"):
        ledger[key] = [{**row, "evidence": evidence_text(row["evidence"])} for row in data[key]
                       if topic == "overall" or topic in row["topics"]]
    if data["version"] == 1:
        return ledger, calculate(ledger)
    profile = data["maintainability"] if topic == "overall" else None
    return ledger, assess(ledger, data["mode"], profile)
