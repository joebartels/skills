# Personal agent skills

Reusable skills for Claude Code, Codex, and OpenCode v2. Each collection lives in one `plugins/<name>/` directory; its `skills/<skill-id>/SKILL.md` files are the canonical runtime content. Harness manifests and catalogs only point to those files.

## Collections

| Package | Purpose |
| --- | --- |
| [go-quality-review](plugins/go-quality-review/README.md) | Graded Go code reviews across focused quality topics. |
| [go-quality-build](plugins/go-quality-build/README.md) | Go authoring guidance for design, modules, builds, testing and runtime behavior. |
| [review-orchestrator](plugins/review-orchestrator/README.md) | Code reviews by several models at once through OpenCode, with a skill for running one and acting on it. |

The [Go review guide](docs/go-quality-review/README.md) covers grading and review contracts. The [Go build authoring guide](docs/go-quality-build/README.md) covers writing and validating focused skills. Installation examples below use `go-quality-review`; substitute another package name to load that collection.

## Use the skills

### Claude Code

For local development from this repository root, run `claude --plugin-dir ./plugins/go-quality-review`. To install the collection through its marketplace:

```sh
claude plugin marketplace add /absolute/path/to/this/repo
claude plugin install go-quality-review@joebartels-skills
```

Claude names an installed skill `/go-quality-review:<skill-id>`. Its [plugin and marketplace docs](https://code.claude.com/docs/en/plugins/create) describe local development and installation.

### Codex

This repository's `.agents/plugins/marketplace.json` exposes the same package. In the Codex desktop app, open the Plugins Directory and choose the `joebartels-skills` source after opening this repository and restarting the app. You can also add this repository as a marketplace with the CLI, then install the plugin:

```sh
codex plugin marketplace add /absolute/path/to/this/repo
codex plugin add go-quality-review@joebartels-skills
```

The package's root `plugin.json` is the [portable Agent Plugins manifest](https://developers.openai.com/plugins/build/plugins); `skills/` is discovered from the package root. Skills remain individually selectable after installation.

### OpenCode v2

From this repository root, `opencode.json` adds `./plugins/go-quality-review/skills` as a skills source. To use the collection while working in other projects, add its **absolute** path to your user-level `opencode.json` or `opencode.jsonc`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "skills": ["/absolute/path/to/this/repo/plugins/go-quality-review/skills"]
}
```

OpenCode v2 resolves a relative `skills` source from the **active working directory**, even if a config was found elsewhere. Use an absolute path for cross-project use, or copy selected skill directories into one of its [discovered skills directories](https://opencode.ai/v2/docs/skills/). A skills-only collection does not need executable OpenCode plugin code.

### OpenChamber

[OpenChamber](https://github.com/openchamber/openchamber) runs its agents through OpenCode, so it uses the OpenCode v2 setup above rather than a manifest of its own. Its desktop, web and CLI builds bundle their own OpenCode, while its VS Code extension uses your installed OpenCode CLI. Whichever OpenCode it runs must support the v2 `skills` sources. Outside this repository, use the absolute path in your user-level OpenCode config.

## Develop and validate

Use Python 3.10+ and install the development dependency before running the repository validator. From the repository root:

```sh
python3 -m pip install -r requirements-dev.txt
python3 scripts/validate.py --version-base origin/main
python3 -m unittest discover -s tests -p 'test*.py'
python3 -m unittest discover -s tests/go-quality-build -p 'test_*.py'
python3 tests/go-quality-review/test_layout.py
python3 tests/go-quality-review/go-quality-report/evals/test_grade.py
(cd plugins/review-orchestrator/skills/multi-model-review/cli && npm ci && npm run check && npm test)
claude plugin validate ./plugins/go-quality-review
claude plugin validate ./plugins/go-quality-build
claude plugin validate ./plugins/review-orchestrator
claude plugin validate .
```

The Python validator checks skill frontmatter and local references, shared Go review contracts and evaluation fixtures, build evaluation suites, plus harness manifests and catalog paths. The calculator tests check the grade arithmetic. These are structural checks; behavior prompts under `tests/go-quality-review/` and `tests/go-quality-build/` require separate model runs and independent review. `claude plugin validate` checks Claude's package and marketplace formats. OpenCode v2 and OpenChamber loading and Codex installation require a session in those harnesses.

To add a skill to an existing package, create `skills/<unique-id>/SKILL.md` with `name` and a trigger-focused `description`; keep supporting files in that skill's own directory. For a new, independent collection, create `plugins/<package-name>/` with a portable `plugin.json`, `.claude-plugin/plugin.json`, and `skills/` tree; add one entry to each marketplace and one skills source to `opencode.json`. Add meaningful evaluation cases and run the validator before installation. Go topic skills also participate in the fixed shared review contract under `tests/go-quality-review/shared/`, so adding one requires updating that contract and the umbrella routing guidance.

### Versioning

Every change to a file under `plugins/<package-name>/` must raise that package's version in the same commit or PR. Use semantic versioning (`MAJOR.MINOR.PATCH`) and set the identical version in both manifests:

| Harness | Reads the version from | Without a bump |
| --- | --- | --- |
| Claude Code | `plugins/<package-name>/.claude-plugin/plugin.json` | Its cache is keyed by version, so `claude plugin update` reports the plugin as current and keeps the old files. |
| Codex | `plugins/<package-name>/plugin.json` (portable manifest) | Installed copies are cached per version, so users may not receive the change. |
| OpenCode v2 and OpenChamber | No version; skills are read from the configured paths | Nothing to update. |

Keep `version` out of both marketplace entries. Claude Code silently prefers the manifest when both are set, so a second copy only drifts. The validator requires matching semantic versions in both manifests and rejects marketplace versions. `--version-base REF` also fails when a package's files changed since its merge-base with REF and its version is not above REF's, counting a file moved between packages against both. It checks the working tree by default; add `--staged` to check the index, which is what `git commit` records. CI compares each pull request with its base commit and each update to the default branch with the commit it replaced. The required `Validate (pull_request)` check must pass against up-to-date `main` before merge. Changes outside `plugins/`, such as repository documentation or evaluations, do not change installed content and need no bump.

## References

- [Claude Code plugin components](https://code.claude.com/docs/en/plugins/components), [marketplaces](https://code.claude.com/docs/en/plugins/publish), and [validation](https://code.claude.com/docs/en/plugins/create)
- [Codex portable plugin packaging](https://developers.openai.com/plugins/build/plugins)
- [OpenCode v2 skills](https://opencode.ai/v2/docs/skills/) and [plugins](https://opencode.ai/v2/docs/plugins/)
