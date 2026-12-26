/** Freeze a changeset: exact commits, the diff between them, and a checkout of the head to read. */

import { exec, execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";

/** The changeset could not be resolved, checked out or prepared. */
export class TargetError extends Error {}

export interface Target {
  /** The commit the change started from: the merge base of the two refs. */
  base: string;
  head: string;
  /** What the author says the change does: its commit messages, or the title of its pull request. */
  intent: string;
  /** Paths changed between base and head, relative to the repository root. */
  files: string[];
  /** The changed files that are generated or lockfiles. The diff does not show them. */
  leftOut: string[];
  diff: string;
  /** A detached checkout of head. */
  worktree: string;
  /** The commands that were run in the checkout, in order. */
  prepared: string[];
}

export async function git(repository: string, ...args: string[]): Promise<string> {
  try {
    const { stdout } = await promisify(execFile)("git", ["-C", repository, ...args], { maxBuffer: 256 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    const { stderr, message } = error as { stderr?: string; message: string };
    throw new TargetError(`git ${args[0]} failed: ${(stderr || message).trim()}`);
  }
}

/** Lockfiles are left to their package manager, as generated files are to their generator. */
const LOCKFILES = new Set(["go.sum", "pnpm-lock.yaml", "package-lock.json", "yarn.lock", "Cargo.lock"]);

/** Freezes the change that `head` adds to `base`, counted from where the two refs diverged. */
export async function freeze(repository: string, base: string, head: string): Promise<Target> {
  const headCommit = (await git(repository, "rev-parse", "--verify", `${head}^{commit}`)).trim();
  const baseCommit = (await git(repository, "merge-base", base, headCommit)).trim();
  const messages = await git(repository, "log", "--reverse", "--format=%B", `${baseCommit}..${headCommit}`);
  return pin(repository, baseCommit, headCommit, messages.trim());
}

/** Freezes the change between two exact commits. `intent` is what its author says it does. */
export async function pin(repository: string, baseCommit: string, headCommit: string, intent: string): Promise<Target> {
  const worktree = await mkdtemp(join(tmpdir(), "review-orchestrator-"));
  await git(repository, "worktree", "add", "--detach", worktree, headCommit);
  const files = (await git(worktree, "diff", "--name-only", "-z", baseCommit, headCommit)).split("\0").filter(Boolean);
  const generated = files.length > 0 ? await generatedFiles(worktree, files) : new Set<string>();
  const leftOut = files.filter((file) => generated.has(file) || LOCKFILES.has(basename(file)));
  const diff = await git(worktree, "diff", baseCommit, headCommit, "--", ".", ...leftOut.map((file) => `:(exclude,literal)${file}`));
  return { base: baseCommit, head: headCommit, intent, files, leftOut, diff, worktree, prepared: [] };
}

/**
 * Runs the config's commands in the checkout, so that what they fetch is there for the models to read.
 *
 * The commands come from the user's own config and run with the user's rights, in a checkout of the
 * change under review. They are meant to fetch, such as `go mod vendor`, not to run the change.
 */
export async function prepare(target: Target, commands: string[]): Promise<Target> {
  for (const command of commands) {
    try {
      await promisify(exec)(command, { cwd: target.worktree, maxBuffer: 256 * 1024 * 1024 });
    } catch (error) {
      const { stderr, message } = error as { stderr?: string; message: string };
      throw new TargetError(`prepare command failed: ${command}: ${(stderr || message).trim()}`);
    }
  }
  return { ...target, prepared: commands };
}

/** The files that .gitattributes marks as generated, or as having no useful diff. */
async function generatedFiles(worktree: string, files: string[]): Promise<Set<string>> {
  // The output is a path, an attribute and its value, over and over.
  const parts = (await git(worktree, "check-attr", "-z", "linguist-generated", "diff", "--", ...files)).split("\0");
  const generated = new Set<string>();
  for (let index = 0; index + 2 < parts.length; index += 3) {
    const [path, attribute, value] = parts.slice(index, index + 3) as [string, string, string];
    const marked = attribute === "linguist-generated" ? value === "set" || value === "true" : value === "unset";
    if (marked) generated.add(path);
  }
  return generated;
}

export async function release(repository: string, target: Target): Promise<void> {
  await git(repository, "worktree", "remove", "--force", target.worktree);
  await rm(target.worktree, { recursive: true, force: true });
}
