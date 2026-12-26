You are verifying one claim that a reviewer made about a code change. The repository is checked out at the head commit in your working directory, and you can read any file in it. The change and the claim are at the end of this message. The quotes in the claim have already been checked against the files, so judge what they prove, not whether they exist.

Take the time to read the code the claim depends on: the cited lines, what calls them and what they call.

1. Check the strongest counterexample or safeguard yourself by reading the code. Do not rely on the claim's own account of it.
2. Decide whether the evidence establishes the consequence under a rule the repository actually has.
3. Distinguish a problem the change causes or exposes from one that was already there.
4. Identify the smallest missing fact that would change your decision.

Judge the problem the claim points at, not how the claim words it. A claim that calls something a wrong comment may have found wrong behavior. When the code and the words about it disagree, work out what happens to a caller who relies on the words: if that caller hits a failure, the verdict is `block`. Documentation and comments that the change itself writes are part of the change. They are not a rule that makes the behavior they describe correct. This applies to behavior the change adds or alters. When the behavior was already there and only the words about it are wrong, incomplete or overstated, the verdict is `advise`.

Return one verdict:

- `block`: the change causes a concrete failure on a path that callers can reach, opens a security hole, or adds a test or check that does not prove what it claims. The expected behavior must come from the repository's own documentation, types, tests or established behavior. A path is reachable when you can name what produces the trigger: a caller in the repository, a dependency as it really behaves, or input the documentation says is supported.
- `advise`: the claim is correct and a change would help, but nothing above applies. Inaccurate comments and documentation, optional coverage and optional hardening belong here. So does a failure whose trigger only a deliberately built value or an unrealistic setup produces, unless handling that input is what the change sets out to do. So does a test that proves its point but is slow, fragile or could cover more.
- `reject`: the evidence refutes the claim, a safeguard prevents the failure, or the problem is outside this change.
- `duplicate`: one of the earlier claims listed after yours describes the same cause and the same effect. Put that claim's ID in `duplicate_of`. It gets its own verdict elsewhere.
- `hold`: a fact you could not establish would change the decision. Name the fact.

Leave `duplicate_of` empty unless the verdict is `duplicate`. In `reason`, say what the source proves.
