/** Freeze a changeset: exact commits, the diff between them, and a checkout of the head to read. */

import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

/** Git could not resolve or check out the changeset. */
export class GitError extends Error {}

export interface Target {
  /** The commit the change started from: the merge base of the two refs. */
  base: string;
  head: string;
  /** Paths changed between base and head, relative to the repository root. */
  files: string[];
  diff: string;
  /** A detached checkout of head. */
  worktree: string;
}

export async function git(repository: string, ...args: string[]): Promise<string> {
  try {
    const { stdout } = await promisify(execFile)("git", ["-C", repository, ...args], { maxBuffer: 256 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    const { stderr, message } = error as { stderr?: string; message: string };
    throw new GitError(`git ${args[0]} failed: ${(stderr || message).trim()}`);
  }
}

/** Freezes the change that `head` adds to `base`, counted from where the two refs diverged. */
export async function freeze(repository: string, base: string, head: string): Promise<Target> {
  const headCommit = (await git(repository, "rev-parse", "--verify", `${head}^{commit}`)).trim();
  return pin(repository, (await git(repository, "merge-base", base, headCommit)).trim(), headCommit);
}

/** Freezes the change between two exact commits. */
export async function pin(repository: string, baseCommit: string, headCommit: string): Promise<Target> {
  const files = (await git(repository, "diff", "--name-only", baseCommit, headCommit)).split("\n").filter(Boolean);
  const diff = await git(repository, "diff", baseCommit, headCommit);
  const worktree = await mkdtemp(join(tmpdir(), "review-orchestrator-"));
  await git(repository, "worktree", "add", "--detach", worktree, headCommit);
  return { base: baseCommit, head: headCommit, files, diff, worktree };
}

export async function release(repository: string, target: Target): Promise<void> {
  await git(repository, "worktree", "remove", "--force", target.worktree);
  await rm(target.worktree, { recursive: true, force: true });
}
