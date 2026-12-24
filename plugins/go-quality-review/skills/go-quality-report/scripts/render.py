#!/usr/bin/env python3
"""Render a validated review record with computed grades. Python 3.10+, stdlib only."""

import argparse
from collections import Counter
from pathlib import Path
import re
import sys

from review_record import (DIMENSIONS, SEVERITIES, TOPICS, assessments, comparison_rows, evidence_text,
                           load, project, severity, validate)


def inline(value):
    # Record strings may contain Markdown links/code, but cannot add structural lines.
    return " ".join(value.split())


def cell(value):
    return re.sub(r"(?<!\\)\|", r"\\|", inline(value))


def table(columns, rows):
    def line(values):
        return "| " + " | ".join(cell(v) for v in values) + " |"
    return [line(columns), line(["---"] * len(columns)), *(line(row) for row in rows)]


def topic_names(finding, topic):
    names = {a["topic"] for a in assessments(finding, topic)}
    return "; ".join(TOPICS[name] for name in TOPICS if name in names)


def consequences(finding, topic):
    by_topic = {a["topic"]: a for a in assessments(finding, topic)}
    result = []
    for name in TOPICS:
        if name not in by_topic:
            continue
        assessment = by_topic[name]
        line = f"{TOPICS[name]} ({assessment['severity']}): {assessment['consequence']}"
        if assessment.get("systemic"):
            line += " Systemic major."
        if "reach" in assessment:
            line += " Reach: " + assessment["reach"]
        result.append(line)
    return inline(" ".join(result))


def count_labels(counts, labels):
    return ", ".join(f"{counts[key]} {label}" for key, label in labels if counts[key])


def progress_summary(reconciliation, findings):
    prior = reconciliation["prior"]
    dispositions = Counter(row["disposition"] for row in prior)
    verified = dispositions["fixed_in_source"] + dispositions["shipped"]
    unit = "finding" if len(prior) == 1 else "findings"
    progress = f"{verified} of {len(prior)} prior {unit} fixed" if prior else "No prior findings"
    if verified:
        progress += " (" + count_labels(dispositions, (("fixed_in_source", "in source"), ("shipped", "shipped"))) + ")"
    remaining = count_labels(dispositions, (("still_open", "still open"), ("reclassified", "reclassified"),
                                            ("superseded", "superseded"), ("unverified", "unverified")))
    if remaining:
        progress += ". " + remaining
    carried_prior = {prior_id for row in reconciliation["current"] if row["origin"] == "carried_forward"
                     for prior_id in row["prior_ids"]}
    excluded = sum(row["disposition"] == "still_open" and row["id"] not in carried_prior for row in prior)
    if excluded:
        noun = "finding" if excluded == 1 else "findings"
        progress += f". The current grade excludes {excluded} still-open prior {noun}"

    by_id = {row["id"]: row["origin"] for row in reconciliation["current"]}
    origins = Counter(by_id.values())
    current = []
    if origins["carried_forward"]:
        current.append(f"{origins['carried_forward']} carried forward")
    for origin, label in (("fix_consequence", "introduced by fixes"),
                          ("new_feature", "introduced by new features"),
                          ("other_change", "introduced by other changes"),
                          ("pre_existing", "newly identified in older code")):
        if origins[origin]:
            severities = Counter(severity(f, "overall") for f in findings if by_id[f["id"]] == origin)
            breakdown = count_labels(severities, ((s, s) for s in SEVERITIES))
            current.append(f"{origins[origin]} {label} ({breakdown})")
    if origins["unknown"]:
        current.append(f"{origins['unknown']} of unknown origin")
    return ["**Verified progress** — " + progress + ".", "",
            "**Current findings** — " + (". ".join(current) or "No findings in the current record") + "."]


def trend_summary(prior, data, reconciliation):
    current = reconciliation["current"]
    regressions = sum(row.get("regression") is True for row in current)
    uncertain = sum(row["origin"] not in ("carried_forward", "pre_existing") and "regression" not in row
                    for row in current)
    lines = [f"**Confirmed regressions** — {regressions}. Unclassified for regression: {uncertain}."]
    trend = reconciliation.get("trend", {"status": "Incomparable", "evidence": "No matched change analysis."})
    lines += ["", f"**Maintainability trend** — {trend['status']}. {inline(trend['evidence'])}"]
    if "maintainability" in prior:
        before, after = ({r["dimension"]: r["rating"] for r in d["maintainability"]["rows"]}
                         for d in (prior, data))
        changes = [f"{name} {before[name]} → {after[name]}" for name in DIMENSIONS if before[name] != after[name]]
        lines += ["", "**Rating changes** — " + (", ".join(changes) or "None") + "."]
    return lines


def render(data, topic=None, comparison=None):
    validate(data)
    topic = topic or data["report"]
    if topic != "overall" and topic not in TOPICS:
        raise ValueError(f"unknown topic: {topic}")
    if topic == "overall" and data["report"] != "overall":
        raise ValueError("a standalone record cannot produce an overall report")
    if comparison is not None and topic != "overall":
        raise ValueError("audit comparison requires an overall report")
    ledger, grade = project(data, topic)
    scoped_topics = [t for t in data["topics"] if topic == "overall" or t["id"] == topic]
    rationale = data["rationale"] if topic == "overall" else scoped_topics[0]["rationale"]
    title = "Go Quality Report" if topic == "overall" else TOPICS[topic]
    lines = [f"# {title} — {grade['overall']}"]
    modern = data["version"] == 2
    if modern:
        label = "Topic" if topic != "overall" else "Change" if data["mode"] == "changeset" else "Engineering"
        lines += ["", f"**{label} grade** — {grade['overall']} · **Defect risk** — {grade['risk']}", ""]
        if grade["overall"] == "Insufficient evidence" and not grade["coverage_gaps"] and topic == "overall":
            lines += ["Insufficient evidence for the engineering assessment. See profile and strengths.", ""]
        for f in data["findings"]:
            if assessments(f, topic) and "release" in f:
                lines += [f"- **{f['id']}** {inline(f['release'])}"]
        if lines[-1]:
            lines.append("")
    if comparison is not None:
        prior, reconciliation = comparison
        prior_rows, current_rows = comparison_rows(prior, data, reconciliation)
        if not modern:
            lines.append("")
        lines += [*progress_summary(reconciliation, data["findings"]), ""]
        if modern:
            lines += [*trend_summary(prior, data, reconciliation), ""]
    lines += ["Scope: " + inline(data["mode"] + "; " + data["scope"]),
             "Coverage: " + inline("; ".join(f"{c['id']}: {c['status']} — {c['reason']}" for c in ledger["coverage"])),
             "Rationale: " + inline(rationale)]
    if ledger["findings"] or grade["overall"] not in ("Not applicable", "Insufficient evidence"):
        lines.append("Finding counts: " + ", ".join(f"{s}={grade['unique_finding_counts'][s]}" for s in SEVERITIES))
    if grade["assessed_scope_grade"]:
        lines.append("Assessed-scope defect grade: " + grade["assessed_scope_grade"] + " (reviewed areas only)")
    findings = sorted((f for f in data["findings"] if assessments(f, topic)),
                      key=lambda f: (SEVERITIES.index(severity(f, topic)), int(f["id"][1:])))
    lines += ["", "## Findings summary", ""]
    lines += table(("ID", "Severity", "Topic", "Finding / consequence", "Evidence", "Correction"), [
        (f["id"], severity(f, topic), topic_names(f, topic), f["title"] + " — " + consequences(f, topic),
         "; ".join(e["reference"] for e in f["evidence"]), f["correction"]) for f in findings])
    if not findings:
        lines += ["", "None found."]
    lines += ["", "## Finding details", ""]
    if not findings:
        lines.append("None found.")
    for f in findings:
        lines += [f"### {f['id']} — {inline(f['title'])}", "",
                  "Severity: " + severity(f, topic), "Topic: " + topic_names(f, topic),
                  "Status: " + f["status"], "Trigger: " + inline(f["trigger"]),
                  "Evidence: " + inline(evidence_text(f["evidence"])),
                  "Consequence: " + consequences(f, topic),
                  "Correction: " + inline(f["owner"] + " — " + f["correction"]),
                  "Verification: Proposed: " + inline(f["verification"]),
                  "Analysis: " + inline(f["cause"] + ". " + f["analysis"]),
                  "Sources: " + inline("; ".join(f["sources"])), ""]
    lines += ["", "## Strengths", ""]
    strengths = [s for s in data["strengths"] if topic == "overall" or topic in s["topics"]]
    for s in sorted(strengths, key=lambda s: int(s["id"][1:])):
        badge = "**Exceptional** " if s.get("exceptional") else ""
        lines.append(f"- [{s['id']}] " + badge + inline(s["description"] + " — " + evidence_text(s["evidence"])))
    if not strengths:
        lines.append("None verified.")
    for s in ledger["safeguards"]:
        lines.append(f"- [{s['id']}] " + inline(f"{'Nonroutine' if s['nonroutine'] else 'Routine'} safeguard for {s['risk']} — {s['evidence']}"))
    lines += ["", "## Checks and limits", ""]
    if not data["checks"]:
        lines.append("No checks recorded; inspected and supplied evidence is labeled above.")
    for check in data["checks"]:
        lines.append("- " + inline(f"{check['kind']}: {check['command']} — {check['result']}"))
    for limit in data["limits"]:
        lines.append("- " + inline(limit))
    lines.append("Grades and structure are computed; evidence, admission, severity and coverage require reviewer judgment.")
    if topic == "overall":
        lines += ["", "## Report cards", ""]
        by_topic = {t["id"]: t for t in data["topics"]}
        card_rows = []
        for name in TOPICS:
            topic_ledger, result = project(data, name)
            entry = by_topic[name]
            coverage = "; ".join(f"{c['status']}: {c['reason']}" for c in topic_ledger["coverage"])
            card_rows.append((TOPICS[name], result["overall"], entry["rationale"] + " " + coverage,
                              "; ".join(entry["cards"]) or "Reviewed in this record"))
        lines += table(("Topic", "Grade/state", "Assessed chunks and coverage limits", "Cards"), card_rows)
        lines += ["", "## Maintainability profile", ""]
        profile = data["maintainability"]
        if "impact" in profile:
            lines += ["Weakness impact: " + profile["impact"], ""]
        by_dimension = {r["dimension"]: r for r in profile["rows"]}
        lines += table(("Dimension", "Rating", "Confidence", "Evidence / counterevidence", "Scope / next validation"), [
            (name, by_dimension[name]["rating"], by_dimension[name]["confidence"], by_dimension[name]["evidence"], by_dimension[name]["limits"])
            for name in DIMENSIONS])
        for key in ("cleanliness", "structure", "extensibility"):
            lines += ["", key.capitalize() + ": " + inline(profile[key])]
    decisions = [d for d in data["decisions"] if topic == "overall" or topic in d["topics"] or
                 (data["report"] != "overall" and d["disposition"] == "related")]
    if decisions:
        lines += ["", "## Ungraded decisions", ""]
        for d in sorted(decisions, key=lambda d: int(d["id"][1:])):
            target = " → " + d["finding_id"] if "finding_id" in d else ""
            topics = "; ".join(TOPICS[name] for name in TOPICS if name in d["topics"])
            lines.append(f"- {d['id']} ({d['disposition']}{target}; {topics}): " + inline(d["title"] + " — " + d["reason"] + " " + evidence_text(d["evidence"])))
    if comparison is not None:
        lines += ["", "## Previous audit comparison", "", "Prior scope: " + inline(prior["scope"]),
                  "", "Current scope: " + inline(data["scope"]), "", "### Prior findings", ""]
        lines += (table(("Prior ID", "Finding", "Disposition", "Current IDs", "Evidence"), prior_rows)
                  if prior_rows else ["No prior findings."])
        lines += ["", "### Current findings", ""]
        if modern:
            decisions = {r["id"]: r for r in reconciliation["current"]}
            for i, row in enumerate(current_rows):
                decision = decisions[row[0]]
                if "regression" in decision:
                    status = "regression" if decision["regression"] else "no regression"
                    current_rows[i] = (*row[:2], f"{row[2]} ({status})", *row[3:])
        lines += (table(("Current ID", "Finding", "Origin", "Prior IDs", "Evidence"), current_rows)
                  if current_rows else ["No current findings."])
    return "\n".join(lines).rstrip() + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("record", type=Path)
    parser.add_argument("--topic", choices=tuple(TOPICS), help="render one topic from an overall record")
    parser.add_argument("--output", type=Path, help="write Markdown here; default stdout")
    parser.add_argument("--prior", type=Path, help="prior review record or finding index for an overall audit comparison")
    parser.add_argument("--reconciliation", type=Path, help="reviewer-authored prior dispositions and current origins")
    args = parser.parse_args()
    if bool(args.prior) != bool(args.reconciliation):
        parser.error("--prior and --reconciliation must be supplied together")
    try:
        inputs = [args.record, args.prior, args.reconciliation] if args.prior else [args.record]
        if args.output and any(args.output.resolve() == path.resolve() or
                               (args.output.exists() and args.output.samefile(path)) for path in inputs):
            raise ValueError("output must not overwrite an input file")
        comparison = (load(args.prior), load(args.reconciliation)) if args.prior else None
        rendered = render(load(args.record), args.topic, comparison)
        if args.output:
            args.output.write_text(rendered, encoding="utf-8")
        else:
            sys.stdout.write(rendered)
    except (ValueError, OSError) as exc:
        parser.exit(2, f"error: {exc}\n")


if __name__ == "__main__":
    main()
