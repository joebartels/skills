"""Contract checks for the three harness entry points."""

import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts/validate.py"
REPOSITORY = SCRIPT.parent.parent


def load_validator():
    spec = importlib.util.spec_from_file_location("repository_validator", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))


def package(root, name, skill="one", version="0.1.0"):
    folder = root / "plugins" / name
    write_json(
        folder / "plugin.json",
        {
            "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
            "name": name,
            "version": version,
            "description": "Example package",
        },
    )
    write_json(folder / ".claude-plugin" / "plugin.json", {"name": name, "version": version})
    skill_file = folder / "skills" / skill / "SKILL.md"
    skill_file.parent.mkdir(parents=True, exist_ok=True)
    skill_file.write_text(f"---\nname: {skill}\ndescription: Use when reviewing code.\n---\n")


def catalogs(root, names):
    write_json(
        root / ".claude-plugin" / "marketplace.json",
        {
            "name": "personal-skills",
            "owner": {"name": "Owner"},
            "plugins": [{"name": name, "source": f"./plugins/{name}"} for name in names],
        },
    )
    write_json(
        root / ".agents" / "plugins" / "marketplace.json",
        {
            "name": "personal-skills",
            "plugins": [
                {
                    "name": name,
                    "source": {"source": "local", "path": f"./plugins/{name}"},
                    "policy": {"installation": "AVAILABLE", "authentication": "ON_INSTALL"},
                    "category": "Productivity",
                }
                for name in names
            ],
        },
    )
    write_json(
        root / "opencode.json",
        {
            "$schema": "https://opencode.ai/config.json",
            "skills": [f"./plugins/{name}/skills" for name in names],
        },
    )


class HarnessLayoutTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        package(self.root, "go-quality-review")
        catalogs(self.root, ["go-quality-review"])

    def errors(self):
        return load_validator().validate_harnesses(self.root)

    def test_valid_collection_is_accepted(self):
        self.assertEqual([], self.errors())

    def test_manifest_version_drift_is_rejected(self):
        write_json(
            self.root / "plugins/go-quality-review/.claude-plugin/plugin.json",
            {"name": "go-quality-review", "version": "0.2.0"},
        )
        self.assertTrue(any("version" in error for error in self.errors()))

    def test_manifest_version_must_be_semantic(self):
        for version in ("", "1.0", "v1.0.0", "01.0.0", "1.2.3\u0664", 1):
            with self.subTest(version=version):
                package(self.root, "go-quality-review", version=version)
                self.assertTrue(any("MAJOR.MINOR.PATCH" in error for error in self.errors()))

    def test_marketplace_entries_cannot_declare_a_competing_version(self):
        for path, edit in ((".claude-plugin/marketplace.json", lambda e: e.update(version="0.1.0")),
                           (".agents/plugins/marketplace.json", lambda e: e.update(version="0.1.0")),
                           (".agents/plugins/marketplace.json", lambda e: e["source"].update(version="0.1.0"))):
            with self.subTest(path=path):
                catalogs(self.root, ["go-quality-review"])
                catalog = json.loads((self.root / path).read_text())
                edit(catalog["plugins"][0])
                write_json(self.root / path, catalog)
                self.assertTrue(any("must not set version" in error for error in self.errors()))

    def test_catalog_and_opencode_paths_must_resolve(self):
        catalogs(self.root, ["missing-package"])
        errors = self.errors()
        self.assertTrue(any("Claude" in error for error in errors))
        self.assertTrue(any("Codex" in error for error in errors))
        self.assertTrue(any("OpenCode" in error for error in errors))

    def test_duplicate_skill_ids_across_packages_are_rejected(self):
        package(self.root, "another-package", skill="one")
        catalogs(self.root, ["go-quality-review", "another-package"])
        self.assertTrue(any("duplicate skill" in error for error in self.errors()))

    def test_broken_skill_reference_is_rejected(self):
        skill = self.root / "plugins/go-quality-review/skills/one/SKILL.md"
        skill.write_text(skill.read_text() + "\n[missing](references/missing.md)\n")
        self.assertTrue(any("missing skill reference" in error for error in self.errors()))

    def test_shared_reference_inside_installed_package_is_accepted(self):
        skills = self.root / "plugins/go-quality-review/skills"
        shared = skills / "shared/references/record.md"
        shared.parent.mkdir(parents=True)
        shared.write_text("Runtime record contract")
        skill = skills / "one/SKILL.md"
        skill.write_text(skill.read_text() + "\n[record](../shared/references/record.md)\n")
        self.assertEqual([], self.errors())

    def test_reference_outside_installed_skills_is_rejected(self):
        folder = self.root / "plugins/go-quality-review"
        (folder / "source-only.md").write_text("Not installed as a skill resource")
        skill = folder / "skills/one/SKILL.md"
        skill.write_text(skill.read_text() + "\n[source](../../source-only.md)\n")
        self.assertTrue(any("missing skill reference" in error for error in self.errors()))

    def test_go_validator_requires_umbrella_skill(self):
        shutil.copytree(
            REPOSITORY / "plugins/go-quality-review/skills",
            self.root / "plugins/go-quality-review/skills",
            dirs_exist_ok=True,
        )
        shutil.copytree(
            REPOSITORY / "tests/go-quality-review",
            self.root / "tests/go-quality-review",
            ignore=shutil.ignore_patterns("__pycache__", "*.pyc"),
        )
        shutil.rmtree(self.root / "plugins/go-quality-review/skills/go-quality-report")
        errors, _, _ = load_validator().validate(self.root)
        self.assertTrue(any("Skill inventory" in error for error in errors))


class VersionBumpTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        package(self.root, "go-quality-review")
        package(self.root, "go-quality-build", skill="two")
        catalogs(self.root, ["go-quality-build", "go-quality-review"])
        self.git("init", "-q", "-b", "main")
        self.commit("base")
        self.git("checkout", "-q", "-b", "change")

    def git(self, *args):
        subprocess.run(["git", "-C", str(self.root), "-c", "user.name=Test", "-c", "user.email=test@example.com",
                        "-c", "commit.gpgsign=false", *args], check=True, capture_output=True)

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", message)

    def errors(self, staged=False):
        return load_validator().validate_version_bumps(self.root, "main", staged)

    def edit_skill(self):
        skill = self.root / "plugins/go-quality-review/skills/one/SKILL.md"
        skill.write_text(skill.read_text() + "More guidance.\n")

    def test_unchanged_packages_need_no_bump(self):
        (self.root / "README.md").write_text("Repository notes outside any package.\n")
        self.commit("docs")
        self.assertEqual([], self.errors())

    def test_committed_package_change_without_bump_is_rejected(self):
        self.edit_skill()
        self.commit("edit skill")
        errors = self.errors()
        self.assertEqual(1, len(errors))
        self.assertIn("go-quality-review", errors[0])

    def test_uncommitted_and_untracked_changes_are_checked(self):
        self.edit_skill()
        self.assertTrue(self.errors())
        self.git("checkout", "--", ".")
        (self.root / "plugins/go-quality-review/skills/one/notes.md").write_text("New file.\n")
        self.assertTrue(self.errors())

    def test_raised_version_passes_and_lower_or_equal_fails(self):
        self.edit_skill()
        for version, ok in (("0.1.0", False), ("0.0.9", False), ("0.1.1", True), ("0.2.0", True), ("1.0.0", True)):
            with self.subTest(version=version):
                package(self.root, "go-quality-review", version=version)
                self.edit_skill()
                self.assertEqual(ok, not self.errors())

    def test_move_between_packages_needs_both_bumps(self):
        source = self.root / "plugins/go-quality-review/skills/one/SKILL.md"
        source.rename(self.root / "plugins/go-quality-build/skills/two/moved.md")
        package(self.root, "go-quality-build", skill="two", version="0.1.1")
        self.commit("move skill")
        errors = self.errors()
        self.assertEqual(1, len(errors))
        self.assertIn("go-quality-review", errors[0])

    def test_version_already_on_advanced_base_is_rejected(self):
        self.edit_skill()
        package(self.root, "go-quality-review", version="0.1.1")
        self.commit("branch bump")
        self.git("checkout", "-q", "main")
        package(self.root, "go-quality-review", version="0.1.1")
        self.commit("other release")
        self.git("checkout", "-q", "change")
        errors = self.errors()
        self.assertEqual(1, len(errors))
        self.assertIn("not above 0.1.1", errors[0])

    def test_staged_mode_checks_the_index(self):
        self.edit_skill()
        self.git("add", "-A")
        package(self.root, "go-quality-review", version="0.1.1")
        self.edit_skill()
        self.assertEqual([], self.errors())
        self.assertTrue(self.errors(staged=True))
        self.git("add", "-A")
        self.assertEqual([], self.errors(staged=True))

    def test_new_package_needs_no_baseline(self):
        package(self.root, "another-package", skill="three")
        self.assertEqual([], self.errors())

    def test_staged_cli_validates_both_manifests_from_the_index(self):
        # Use the real skill inventory so the public validator can run end to end.
        self.root = self.root / "cli"
        for directory in ("plugins", "tests", ".agents", ".claude-plugin"):
            shutil.copytree(REPOSITORY / directory, self.root / directory, ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copyfile(REPOSITORY / "opencode.json", self.root / "opencode.json")
        self.git("init", "-q", "-b", "main")
        self.commit("baseline")
        package_dir = self.root / "plugins/go-quality-review"
        portable = package_dir / "plugin.json"
        claude = package_dir / ".claude-plugin/plugin.json"
        for path in (portable, claude):
            manifest = json.loads(path.read_text())
            major, minor, patch = manifest["version"].split(".")
            manifest["version"] = f"{major}.{minor}.{int(patch) + 1}"
            write_json(path, manifest)
        self.git("add", str(portable))
        command = [sys.executable, str(SCRIPT), "--root", str(self.root), "--version-base", "HEAD", "--staged"]
        result = subprocess.run(command, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("manifest version mismatch", result.stdout)

        self.git("add", str(claude))
        self.git("restore", "--source=HEAD", "--worktree", str(claude))
        result = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_unknown_base_is_reported(self):
        errors = load_validator().validate_version_bumps(self.root, "no-such-ref")
        self.assertTrue(any("could not run" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
