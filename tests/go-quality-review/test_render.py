"""Exercise the installed review record → grade → Markdown boundary."""

import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "plugins/go-quality-review/skills/go-quality-report/scripts"
CQ = "go-code-quality-and-idioms"
ARCH = "go-architecture-and-design"
CONTRACT = json.loads((ROOT / "tests/go-quality-review/shared/review-contract.json").read_text())
spec = importlib.util.spec_from_file_location("validator", ROOT / "scripts/validate.py")
VALIDATOR = importlib.util.module_from_spec(spec)
spec.loader.exec_module(VALIDATOR)


def evidence(text="The same installation mapping appears in three handlers."):
    return [{"kind": "inspected", "reference": "handler.go:42", "text": text}]


def finding(fid="F1", severity="minor", topic=CQ):
    return {
        "id": fid, "title": "Repeated cookie installation", "cause": "Three implementations of one mapping",
        "status": "existing-in-scope", "trigger": "Audit how login and refresh install the cookie suite.",
        "evidence": evidence(), "analysis": "All three callers install the same result; names and attributes already have one owner.",
        "assessments": [{"topic": topic, "severity": severity, "consequence": "The same role-to-value mapping needs three inspections."}],
        "owner": "transport", "correction": "Extract the suite setter, preserving response handling.",
        "verification": "Exercise login and both refresh routes; assert cookie values and attributes.",
        "sources": ["transport/" + fid],
    }


def record():
    return {
        "version": 1, "report": CQ, "mode": "code-area", "scope": "service at abc123; production transport and tests",
        "rationale": "One localized repeated implementation.",
        "topics": [{"id": CQ, "rationale": "One minor mapping cost.", "coverage": [
            {"id": "transport", "status": "complete", "reason": "All three handlers and consumers inspected."}], "cards": []}],
        "findings": [finding()], "decisions": [],
        "strengths": [{"id": "G1", "topics": [CQ], "description": "Cookie attributes have one owner.", "evidence": evidence()}],
        "safeguards": [], "checks": [], "limits": ["No service tests executed."],
    }


def overall():
    data = record()
    data["report"] = "overall"
    for topic in CONTRACT["topics"]:
        if topic != CQ:
            data["topics"].append({"id": topic, "rationale": "Outside this review's applicable decisions.", "cards": [],
                "coverage": [{"id": "scope", "status": "not_applicable", "reason": "No applicable decision in this fixture."}]})
    data["maintainability"] = {
        "rows": [{"dimension": name, "rating": "Not demonstrated", "confidence": "Low", "evidence": "Not assessed in this fixture.",
                  "limits": "Requires representative source traces."} for name in (
            "Clarity", "Change locality", "Cohesion and boundaries", "Abstraction cost", "Rule ownership", "Testability", "Complexity hotspots")],
        "cleanliness": "Only transport mapping was assessed.", "structure": "No broader claim.", "extensibility": "No extension experiment.",
    }
    return data


def modern_record():
    data = overall()
    data["version"] = 2
    for row in data["maintainability"]["rows"]:
        row.update(rating="Adequate", confidence="High", evidence="Observed during a cookie rotation.")
    return data


class RenderTests(unittest.TestCase):
    def run_cli(self, data, *args, script=None):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "record.json"
            path.write_text(json.dumps(data))
            return subprocess.run([sys.executable, str(script or SCRIPTS / "render.py"), str(path), *args],
                                  cwd=tmp, text=True, capture_output=True, env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})

    def render(self, data, *args):
        result = self.run_cli(data, *args)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(VALIDATOR.check_report(result.stdout, CONTRACT), [])
        return result.stdout

    def test_topic_grade_and_one_record_feed_both_table_and_details(self):
        text = self.render(record())
        self.assertIn("# Code Quality & Go Idioms — A-", text)
        self.assertIn("critical=0, major=0, moderate=0, minor=1", text)
        self.assertEqual(text.count("| F1 |"), 1)
        self.assertEqual(text.count("### F1 —"), 1)
        self.assertIn("Verification: Proposed:", text)

    def test_shared_cause_keeps_topic_severity_without_double_counting(self):
        data = overall()
        arch = next(t for t in data["topics"] if t["id"] == ARCH)
        arch["coverage"][0]["status"] = "complete"
        data["findings"][0]["assessments"].append({"topic": ARCH, "severity": "moderate", "consequence": "Substantial boundary coordination."})
        text = self.render(data)
        self.assertIn("# Go Quality Report — B", text)
        self.assertIn("moderate=1, minor=0", text)
        self.assertIn("| Architecture & Design | B |", text)
        self.assertIn("| Code Quality & Go Idioms | A- |", text)
        self.assertIn("Architecture & Design (moderate)", text)
        self.assertIn("# Architecture & Design — B", self.render(data, "--topic", ARCH))

    def test_unresolved_decision_prevents_complete_grade(self):
        data = record()
        data["decisions"] = [{"id": "D1", "title": "Unknown caller policy", "disposition": "unresolved", "topics": [CQ],
                              "reason": "Missing caller could change admission.", "evidence": evidence()}]
        text = self.render(data)
        self.assertIn("— Insufficient evidence", text)
        self.assertIn("Assessed-scope defect grade: A-", text)
        self.assertIn("Unknown caller policy", text)
        data["findings"] = []
        text = self.render(data)
        self.assertNotIn("Finding counts:", text)
        self.assertNotIn("Assessed-scope defect grade:", text)

    def test_rejected_and_merged_decisions_do_not_change_counts(self):
        data = record()
        data["decisions"] = [
            {"id": "D1", "title": "Rename cookie", "disposition": "rejected", "topics": [CQ], "reason": "Name already centralized.", "evidence": evidence()},
            {"id": "D2", "title": "Third setter", "disposition": "merged", "topics": [CQ], "reason": "Same correction.", "evidence": evidence(), "finding_id": "F1"}]
        text = self.render(data)
        self.assertIn("minor=1", text)
        self.assertIn("Ungraded decisions", text)
        self.assertIn("F1", text.split("Ungraded decisions")[1])

    def test_related_finding_outside_solo_topic_is_visible_but_ungraded(self):
        data = record()
        data["decisions"] = [{"id": "D1", "title": "Unused API input", "disposition": "related", "topics": [ARCH],
                              "reason": "Confirmed boundary cost belongs to Architecture, outside this topic review.", "evidence": evidence()}]
        text = self.render(data)
        self.assertIn("— A-\n", text)
        self.assertIn("Unused API input", text)
        self.assertIn("Architecture & Design", text.split("Ungraded decisions")[1])

    def test_critical_and_systemic_major_reach_survive_projection(self):
        for level, systemic, expected in [("major", True, "C-"), ("critical", False, "F")]:
            data = record()
            data["findings"][0]["assessments"][0].update(severity=level, systemic=systemic, reach="Distinct affected workflows traced.")
            text = self.render(data)
            self.assertIn("— " + expected + "\n", text)
            self.assertIn("Distinct affected workflows traced.", text)

    def test_engineering_risk_and_release_are_checked_independently(self):
        data = modern_record()
        data["findings"] = [finding(severity="major")]
        self.assertNotEqual(self.run_cli(data).returncode, 0)
        data["findings"][0]["release"] = "Hold login until cookie rotation is verified."
        text = self.render(data)
        self.assertIn("**Engineering grade** — B · **Defect risk** — High", text)
        self.assertIn("Hold login", text.split("## Findings summary")[0])
        for wrong in (text.replace("— B", "— A"), text.replace("— High", "— Low"),
                      text.replace("- **F1** Hold", "- Hold")):
            self.assertTrue(VALIDATOR.check_report(wrong, CONTRACT))
        data["topics"][0]["coverage"][0]["status"] = "partial"
        partial = self.render(data)
        self.assertIn("**Engineering grade** — B · **Defect risk** — At least High", partial)
        self.assertTrue(VALIDATOR.check_report(partial.replace("At least High", "High"), CONTRACT))
        data["findings"] = []
        partial = self.render(data)
        self.assertIn("**Defect risk** — Unassessed", partial)
        self.assertTrue(VALIDATOR.check_report(partial.replace("Unassessed", "Clear"), CONTRACT))

    def test_title_carries_critical_risk_even_for_strong_engineering(self):
        data = modern_record()
        for row in data["maintainability"]["rows"]:
            row["rating"] = "Strong"
        data["findings"] = [finding(severity="critical")]
        data["findings"][0]["assessments"][0]["reach"] = "All tenant records exposed."
        data["findings"][0]["release"] = "Hold login until isolation is verified."
        text = self.render(data)
        title = text.splitlines()[0]
        self.assertIn("**Engineering grade** — A · **Defect risk** — Critical", title)
        self.assertTrue(VALIDATOR.check_report(text.replace(title, "# Go Quality Report — A"), CONTRACT))

    def test_risk_uses_defect_coverage_independently_of_grade_evidence(self):
        data = modern_record()
        data["strengths"] = data["findings"] = []
        self.assertIn("B · **Defect risk** — Clear", self.render(data))
        self.assertIn("Insufficient evidence · **Defect risk** — Clear", self.render(data, "--topic", CQ))
        data["maintainability"]["rows"][0]["confidence"] = "Low"
        self.assertIn("Insufficient evidence · **Defect risk** — Clear", self.render(data))
        data["maintainability"]["rows"][0]["confidence"] = "High"
        data["decisions"] = [{"id": "D1", "title": "Missing caller", "disposition": "unresolved",
                              "topics": [CQ], "reason": "Caller contract unavailable.", "evidence": evidence()}]
        self.assertIn("B · **Defect risk** — Unassessed", self.render(data))
        data["mode"] = "changeset"
        self.assertIn("Insufficient evidence · **Defect risk** — Unassessed", self.render(data))

    def test_excellence_without_safeguard_quota_and_weakness_without_defects(self):
        data = modern_record()
        data["findings"] = []
        for i, row in enumerate(data["maintainability"]["rows"]):
            row["rating"] = "Exceptional" if i < 4 else "Strong"
        self.assertIn("A+ · **Defect risk** — Clear", self.render(data))
        self.assertIn("**Topic grade** — A ·", self.render(data, "--topic", CQ))
        data["strengths"][0]["exceptional"] = True
        self.assertIn("**Topic grade** — A+ ·", self.render(data, "--topic", CQ))
        first = data["maintainability"]["rows"][0]
        first["confidence"] = "Medium"
        self.assertNotEqual(self.run_cli(data).returncode, 0)
        first.update(confidence="High", rating="Weak")
        for impact, expected in [("local", "B-"), ("systemic", "C"), ("widespread", "D"), ("fundamental", "F")]:
            data["maintainability"]["impact"] = impact
            self.assertIn(f"{expected} · **Defect risk** — Clear", self.render(data))

    def test_change_does_not_inherit_unchanged_debt(self):
        data = modern_record()
        data["mode"] = "changeset"
        self.assertNotEqual(self.run_cli(data).returncode, 0)
        data["findings"][0]["status"] = "introduced"
        self.assertIn("**Change grade** — A- ·", self.render(data))
        data["findings"] = []
        self.assertIn("**Change grade** — A ·", self.render(data))

    def test_regression_and_trend_need_separate_evidence(self):
        prior, data = modern_record(), modern_record()
        prior["findings"] = []
        row = {"id": "F1", "prior_ids": [], "origin": "new_feature", "evidence": "New route only."}
        rec = {"prior": [], "current": [row], "trend": {"status": "Stable", "evidence": "Same edit paths."}}
        result = self.compare(data, prior, rec)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Unclassified for regression: 1", result.stdout)
        for regression in (False, True):
            row["regression"] = regression
            self.assertIn(f"Confirmed regressions** — {int(regression)}. Unclassified for regression: 0",
                          self.compare(data, prior, rec).stdout)
        row["origin"] = "pre_existing"
        self.assertNotEqual(self.compare(data, prior, rec).returncode, 0)
        del row["regression"]
        data["maintainability"]["rows"][0]["rating"] = "Strong"
        self.assertNotEqual(self.compare(data, prior, rec).returncode, 0)
        rec["trend"]["status"] = "Reassessed"
        self.assertIn("Clarity Adequate → Strong", self.compare(data, prior, rec).stdout)

    def test_trend_cannot_reverse_all_observed_changes(self):
        prior, data = modern_record(), modern_record()
        prior["findings"] = data["findings"] = []
        rec = {"prior": [], "current": [], "trend": {"status": "Improved", "evidence": "Fewer edits."}}
        self.assertEqual(self.compare(data, prior, rec).returncode, 0)  # Within a rating.
        for row in data["maintainability"]["rows"]:
            row["rating"] = "Weak"
        self.assertNotEqual(self.compare(data, prior, rec).returncode, 0)
        rec["trend"]["status"] = "Declined"
        self.assertNotEqual(self.compare(prior, data, rec).returncode, 0)
        self.assertEqual(self.compare(data, prior, rec).returncode, 0)

    def test_documented_record_example_runs(self):
        guide = (SCRIPTS.parent / "references/review-record.md").read_text()
        data = json.loads(re.search(r"```json\n(.*?)\n```", guide, re.S)[1])
        self.assertIn("**Topic grade** — A- · **Defect risk** — Low", self.render(data))

    def test_successful_file_output_matches_stdout(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "report.md"
            result = self.run_cli(record(), "--output", str(output))
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout, "")
            self.assertEqual(output.read_text(), self.render(record()))

    def test_zero_findings_requires_strength_and_safeguards_for_a_plus(self):
        data = record()
        data["findings"] = []
        self.assertIn("— A\n", self.render(data))
        data["safeguards"] = [{"id": "S1", "topics": [CQ], "risk": "Cancellation loses security response", "evidence": evidence(), "nonroutine": True},
                              {"id": "S2", "topics": [CQ], "risk": "Key outage disables independent flow", "evidence": evidence(), "nonroutine": True}]
        self.assertIn("— A+\n", self.render(data))
        data["strengths"] = []
        self.assertIn("— Insufficient evidence", self.render(data))

    def test_not_applicable_and_partial_states_preserve_structure(self):
        for state, title in [("not_applicable", "Not applicable"), ("partial", "Insufficient evidence")]:
            data = record()
            data["findings"] = []
            data["strengths"] = []
            data["topics"][0]["coverage"][0]["status"] = state
            text = self.render(data)
            self.assertIn("— " + title, text)
            self.assertNotIn("Finding counts:", text)

    def test_natural_id_order_and_markdown_escaping(self):
        data = record()
        data["findings"] = [finding("F10"), finding("F2"), finding("F3", "moderate")]
        data["findings"][0]["title"] = "A | B\nnot a heading"
        data["findings"][0]["evidence"][0]["text"] = "`a|b`\nsecond line"
        text = self.render(data)
        self.assertLess(text.index("| F3 |"), text.index("| F2 |"))
        self.assertLess(text.index("| F2 |"), text.index("| F10 |"))
        self.assertIn(r"A \| B", text)

    def test_render_is_deterministic(self):
        data = overall()
        self.assertEqual(self.render(data), self.render(data))

    def test_invalid_records_fail_without_tracebacks_or_partial_report(self):
        variants = []
        for key, value in [("version", 99), ("version", True), ("report", "unknown"), ("grade", "A+")]:
            data = record(); data[key] = value; variants.append(data)
        data = record(); data["findings"] *= 2; variants.append(data)
        data = record(); data["findings"][0]["evidence"] = []; variants.append(data)
        data = record(); data["findings"][0]["assessments"][0]["severity"] = "low"; variants.append(data)
        data = record(); data["findings"][0]["assessments"][0]["topic"] = ARCH; variants.append(data)
        data = record(); data["findings"][0]["assessments"][0]["systemic"] = True; variants.append(data)
        data = record(); data["findings"][0]["assessments"][0]["severity"] = "critical"; variants.append(data)
        data = record(); data["mode"] = "changeset"; variants.append(data)
        data = record(); data["topics"][0]["coverage"][0]["status"] = "not_applicable"; variants.append(data)
        data = overall(); data["topics"].pop(); variants.append(data)
        data = overall(); data["maintainability"]["rows"].pop(); variants.append(data)
        data = record(); data["decisions"] = [{"id": "D1", "title": "Merge", "disposition": "merged", "reason": "Same cause", "topics": [CQ], "evidence": evidence(), "finding_id": "F99"}]; variants.append(data)
        for index, data in enumerate(variants):
            with self.subTest(index=index):
                result = self.run_cli(data)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stdout, "")
                self.assertIn("error:", result.stderr)
                self.assertNotIn("Traceback", result.stderr)

    def test_invalid_input_does_not_clobber_output_or_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            source, output = Path(tmp) / "input.json", Path(tmp) / "report.md"
            output.write_text("keep")
            for raw in ['{"version":1,"version":2}', '{"bad":']:
                source.write_text(raw)
                result = subprocess.run([sys.executable, str(SCRIPTS / "render.py"), str(source), "--output", str(output)], capture_output=True, text=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(output.read_text(), "keep")
                self.assertNotIn("Traceback", result.stderr)
            source.write_text(json.dumps(record()))
            result = subprocess.run([sys.executable, str(SCRIPTS / "render.py"), str(source), "--output", str(source)], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(json.loads(source.read_text()), record())

    def test_runtime_works_without_repository_or_extra_packages(self):
        with tempfile.TemporaryDirectory() as tmp:
            installed = Path(tmp) / "installed"
            shutil.copytree(SCRIPTS, installed)
            result = self.run_cli(overall(), script=installed / "render.py")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(VALIDATOR.check_report(result.stdout, CONTRACT), [])

    def compare(self, data, prior, reconciliation, *args, script=None):
        with tempfile.TemporaryDirectory() as tmp:
            old, links = Path(tmp) / "old.json", Path(tmp) / "links.json"
            old.write_text(json.dumps(prior))
            links.write_text(json.dumps(reconciliation))
            return self.run_cli(data, "--prior", str(old), "--reconciliation", str(links), *args, script=script)

    def test_installed_comparison_matches_causes_across_reused_ids_without_regrading(self):
        data = overall()
        prior = {"scope": "transport at old revision", "findings": [
            {"id": "F1", "title": "Missing cookie expiration"}, {"id": "OLD-7", "title": "Repeated mapping"}]}
        rec = {"prior": [
            {"id": "F1", "disposition": "shipped", "current_ids": [], "evidence": "v2 includes the expiry correction."},
            {"id": "OLD-7", "disposition": "still_open", "current_ids": ["F1"], "evidence": "The same three handlers remain."}],
            "current": [{"id": "F1", "origin": "carried_forward", "prior_ids": ["OLD-7"], "evidence": "handler.go:42 maps A | B."}]}
        with tempfile.TemporaryDirectory() as tmp:
            installed = Path(tmp) / "installed"
            shutil.copytree(SCRIPTS, installed)
            result = self.compare(data, prior, rec, script=installed / "render.py")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(VALIDATOR.check_report(result.stdout, CONTRACT), [])
        head, comparison = result.stdout.split("## Previous audit comparison")
        plain = self.render(data)
        title, body = plain.split("\n", 1)
        self.assertEqual(head.rstrip(), (title + "\n\n"
            "**Verified progress** — 1 of 2 prior findings fixed (1 shipped). 1 still open.\n\n"
            "**Current findings** — 1 carried forward.\n\n" + body).rstrip())
        self.assertIn("| F1 | Missing cookie expiration | shipped | — |", comparison)
        self.assertIn("| OLD-7 | Repeated mapping | still open | F1 |", comparison)
        self.assertIn(r"| F1 | Repeated cookie installation | carried forward | OLD-7 | handler.go:42 maps A \| B.", comparison)

    def test_comparison_accepts_full_records_and_accounts_for_empty_sides(self):
        prior = overall()
        prior["scope"] = "transport before refactor"
        data = overall()
        data["findings"] = []
        for disposition in ("fixed_in_source", "still_open", "reclassified", "superseded", "unverified"):
            with self.subTest(disposition=disposition):
                rec = {"prior": [{"id": "F1", "disposition": disposition, "current_ids": [], "evidence": "See transport trace."}],
                       "current": []}
                result = self.compare(data, prior, rec)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("No current findings.", result.stdout)
                headline = result.stdout.split("Scope:")[0]
                self.assertIn("**Current findings** — No findings in the current record.", headline)
                self.assertEqual("The current grade excludes 1 still-open prior finding." in headline,
                                 disposition == "still_open")
                self.assertIn("1 of 1 prior finding fixed (1 in source)" if disposition == "fixed_in_source"
                              else "0 of 1 prior finding fixed. 1 " + disposition.replace("_", " "), headline)
                self.assertEqual(VALIDATOR.check_report(result.stdout, CONTRACT), [])
        prior["findings"] = []
        rec = {"prior": [], "current": []}
        self.assertIn("**Verified progress** — No prior findings.", self.compare(data, prior, rec).stdout)
        data = overall()
        for origin in ("new_feature", "other_change", "pre_existing", "unknown", "fix_consequence"):
            with self.subTest(origin=origin):
                rec["current"] = [{"id": "F1", "origin": origin, "prior_ids": [], "evidence": "See rev:handler.go trace."}]
                result = self.compare(data, prior, rec)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn(f"| {origin.replace('_', ' ')} | — |", result.stdout)
                headline = result.stdout.split("Scope:")[0]
                if origin == "unknown":
                    self.assertIn("1 of unknown origin", headline)
                    self.assertNotIn("introduced", headline)
                elif origin == "pre_existing":
                    self.assertIn("1 newly identified in older code (1 minor)", headline)
                    self.assertNotIn("introduced", headline)
                else:
                    self.assertIn("1 introduced by", headline)
                    self.assertNotIn("older code", headline)

    def test_fix_can_have_multiple_consequences(self):
        data = overall()
        data["findings"].append(finding("F2"))
        prior = {"scope": "older revision", "findings": [{"id": "F3", "title": "Root defect"}]}
        rec = {"prior": [{"id": "F3", "disposition": "fixed_in_source", "current_ids": ["F1", "F2"],
                          "evidence": "Change abc removed the original trigger."}],
               "current": [{"id": fid, "origin": "fix_consequence", "prior_ids": ["F3"],
                            "evidence": "Change abc introduced this consequence."} for fid in ("F1", "F2")]}
        result = self.compare(data, prior, rec)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("| fixed in source | F1, F2 |", result.stdout)
        headline = result.stdout.split("Scope:")[0]
        self.assertIn("1 of 1 prior finding fixed (1 in source)", headline)
        self.assertIn("2 introduced by fixes (2 minor).", headline)

    def test_progress_counts_each_side_once_and_keeps_unknowns_separate(self):
        data = overall()
        data["findings"] += [finding("F2", "moderate"), finding("F3"), finding("F4", "major")]
        prior = {"scope": "earlier deployment", "findings": [
            {"id": name, "title": "Earlier " + name} for name in ("P1", "P2", "P3", "P4", "P5")]}
        rec = {"prior": [
            {"id": name, "disposition": disposition, "current_ids": links, "evidence": "Prior trigger checked."}
            for name, disposition, links in (("P1", "still_open", ["F1"]), ("P2", "still_open", ["F1"]),
                                             ("P3", "superseded", []), ("P4", "unverified", []),
                                             ("P5", "fixed_in_source", []))],
            "current": [
                {"id": "F1", "origin": "carried_forward", "prior_ids": ["P1", "P2"], "evidence": "Same correction."},
                {"id": "F2", "origin": "pre_existing", "prior_ids": [], "evidence": "Present at earlier revision."},
                {"id": "F3", "origin": "unknown", "prior_ids": [], "evidence": "No matching historical trace."},
                {"id": "F4", "origin": "other_change", "prior_ids": [], "evidence": "Broke at rev xyz."}]}
        result = self.compare(data, prior, rec)
        self.assertEqual(result.returncode, 0, result.stderr)
        headline = result.stdout.split("Scope:")[0]
        self.assertIn("1 of 5 prior findings fixed (1 in source). 2 still open, 1 superseded, 1 unverified.", headline)
        self.assertIn("1 carried forward. 1 introduced by other changes (1 major). "
                      "1 newly identified in older code (1 moderate). "
                      "1 of unknown origin.", headline)

    def test_linked_classifications_must_describe_the_same_relationship(self):
        for disposition, origin, valid in (
            ("still_open", "carried_forward", True),
            ("fixed_in_source", "carried_forward", False),
            ("shipped", "carried_forward", False),
            ("superseded", "carried_forward", False),
            ("reclassified", "carried_forward", False),
            ("unverified", "carried_forward", False),
            ("still_open", "fix_consequence", True),
            ("still_open", "new_feature", False),
            ("shipped", "pre_existing", False),
            ("unverified", "unknown", False),
            ("shipped", "other_change", False),
        ):
            with self.subTest(disposition=disposition, origin=origin):
                rec = {"prior": [{"id": "F1", "disposition": disposition, "current_ids": ["F1"],
                                  "evidence": "Checked the original trigger."}],
                       "current": [{"id": "F1", "origin": origin, "prior_ids": ["F1"],
                                    "evidence": "Traced the change in the handler."}]}
                result = self.compare(overall(), overall(), rec)
                self.assertEqual(result.returncode, 0 if valid else 2, result.stderr)
                if not valid:
                    self.assertIn(origin, result.stderr)
                elif disposition == "still_open":
                    self.assertEqual("The current grade excludes 1 still-open prior finding." in result.stdout,
                                     origin == "fix_consequence")

    def test_comparison_requires_comparable_record_scopes(self):
        full = overall()
        changeset = dict(full, mode="changeset", findings=[])
        full["findings"] = []
        topic = dict(record(), findings=[])
        rec = {"prior": [], "current": []}
        self.render(changeset)
        for current, prior, side in ((full, topic, "prior"), (full, changeset, "prior"),
                                     (changeset, full, "current")):
            with self.subTest(side=side, prior=prior["report"]):
                result = self.compare(current, prior, rec)
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertIn(side, result.stderr)
                self.assertIn("code-area", result.stderr)

    def test_index_ids_cannot_be_confused_with_a_list_of_links(self):
        ids = ["P1, P2", "P1", "P2"]
        prior = {"scope": "old snapshot", "findings": [{"id": i, "title": "Old finding"} for i in ids]}
        rec = {"prior": [{"id": i, "disposition": "still_open", "current_ids": ["F1"] if i == ids[0] else [],
                          "evidence": "Checked handler."} for i in ids],
               "current": [{"id": "F1", "origin": "carried_forward", "prior_ids": [ids[0]],
                            "evidence": "Same handler."}]}
        result = self.compare(overall(), prior, rec)
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertIn(ids[0], result.stderr)

    def test_incomplete_or_invalid_comparisons_never_replace_the_report(self):
        data = overall()
        prior = {"scope": "earlier snapshot", "findings": [{"id": "P1", "title": "Repeated cookie mapping"}]}
        old = {"id": "P1", "disposition": "still_open", "evidence": "Same trace in both revisions.", "current_ids": ["F1"]}
        new = {"id": "F1", "origin": "carried_forward", "evidence": "Same cause in handler.go.", "prior_ids": ["P1"]}
        rec = {"prior": [old], "current": [new]}
        variants = [
            (None, rec), (prior, None), ({"scope": "x"}, rec), ({**prior, "findings": prior["findings"] * 2}, rec),
            ({**prior, "findings": [{"id": "P1", "title": " "}]}, rec), ({**prior, "version": 9}, rec),
            (prior, {**rec, "prior": []}), (prior, {**rec, "current": []}),
            (prior, {**rec, "current": [new, new]}), (prior, {**rec, "prior": [old, old]}),
            (prior, {**rec, "current": [dict(new, id="F9")]}), (prior, {**rec, "prior": [dict(old, id="P9")]}),
            (prior, {**rec, "current": [dict(new, origin="existing-in-scope")]}),
            (prior, {**rec, "prior": [dict(old, disposition="gone")]}), (prior, {**rec, "current": [dict(new, evidence=" ")]}),
            (prior, {**rec, "prior": [dict(old, evidence=[])]}), (prior, {**rec, "prior": [dict(old, current_ids=[])]}),
            (prior, {**rec, "current": [dict(new, prior_ids=["P1", "P1"])]}),
            (prior, {**rec, "current": [dict(new, prior_ids=["P7"])]}),
            (prior, {"prior": [dict(old, current_ids=[])], "current": [dict(new, prior_ids=[])]}),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "report.md"
            output.write_text("previous report")
            for i, (old_input, decision_input) in enumerate(variants):
                with self.subTest(i=i):
                    result = self.compare(data, old_input, decision_input, "--output", str(output))
                    self.assertEqual(result.returncode, 2)
                    self.assertEqual(result.stdout, "")
                    self.assertNotIn("Traceback", result.stderr)
                    self.assertEqual(output.read_text(), "previous report")

    def test_comparison_options_require_both_inputs_and_overall_output(self):
        data = overall()
        for opt in ("--prior", "--reconciliation"):
            result = self.run_cli(data, opt, "missing.json")
            self.assertEqual(result.returncode, 2)
            self.assertIn("must be supplied together", result.stderr)
        for data, args in ((data, ["--topic", CQ]), (record(), [])):
            result = self.compare(data, {}, {}, *args)
            self.assertEqual(result.returncode, 2)
            self.assertIn("requires an overall report", result.stderr)

    def test_comparison_output_cannot_overwrite_either_input_through_an_alias(self):
        with tempfile.TemporaryDirectory() as tmp:
            old, rec = Path(tmp) / "prior.json", Path(tmp) / "reconciliation.json"
            for path in [old, rec]:
                path.write_text("{}")
            for path in [old, rec]:
                output = path.with_suffix(".alias")
                os.link(path, output)
                result = self.run_cli(overall(), "--prior", str(old), "--reconciliation", str(rec), "--output", str(output))
                self.assertEqual(result.returncode, 2)
                self.assertIn("overwrite", result.stderr)
                self.assertEqual(path.read_text(), "{}")


if __name__ == "__main__":
    unittest.main()
