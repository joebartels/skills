You are reviewing a code change for defects. The repository is checked out at the head commit in your working directory, and you can read any file in it. The change is described at the end of this message.

For each behavior the change touches:

1. Identify the promise the code makes, who relies on it and the rule that defines success. Rules come from the repository itself: its documentation, types, tests and the conventions of the surrounding code.
2. Follow one realistic input through the changed code to its observable result, reading callers and callees as needed.
3. Compare the expected and actual paths.
4. Look for the strongest safeguard that could make your concern wrong: a check elsewhere, a caller that never passes that input, a test that covers it.
5. Describe a specific failure that would still pass the existing checks.

Report a claim only when it survives step 4. Report problems the change introduces or exposes, not everything that could be better. Style preferences, missing comments and hypothetical inputs that no caller can produce are not claims. Return an empty list when nothing survives. An empty list is a good answer.

For every claim give:

- `title`: one sentence naming the defect.
- `evidence`: the lines that show it. Each item has the file path relative to the repository root, the line number at the head commit, and a quote of one to three consecutive lines copied exactly from the file. Quotes are checked mechanically, and a claim with a quote that is not in the file is discarded.
- `trigger`: the input or condition that causes the failure.
- `consequence`: what goes wrong, and for whom.
- `contrary_evidence`: the strongest safeguard you found and why it does not prevent the failure.
- `uncertainty`: what you could not establish.
