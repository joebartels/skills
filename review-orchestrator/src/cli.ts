import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

import { Command, InvalidArgumentError } from "commander";

import { ConfigError, loadConfig } from "./config.ts";
import { CaseError, details, evaluate, loadCases, progress, type Run, scorecard } from "./eval.ts";
import { review } from "./graph.ts";
import { type Agent, opencode, OpencodeError } from "./opencode.ts";
import { answered, passed, probe, type Report } from "./probe.ts";
import { render } from "./report.ts";
import { stored } from "./store.ts";
import { freeze, git, prepare, release, TargetError } from "./target.ts";

interface ReviewFlags {
  config: string;
  base: string;
  head: string;
  out?: string;
  timeout: number;
}

interface EvalFlags {
  cases: string;
  config: string[];
  grader: string;
  group?: string;
  quick?: boolean;
  runs: number;
  out?: string;
  timeout: number;
}

/** Runs the command line and returns the process exit status. */
export async function main(args: string[], agent: Agent = opencode): Promise<number> {
  let status = 0;
  // Ctrl-C cancels the running call so that it can remove its session.
  const interrupt = new AbortController();
  const onInterrupt = () => interrupt.abort();
  process.once("SIGINT", onInterrupt);

  const program = new Command("review-orchestrator").description(
    "Orchestrate code reviews across models through OpenCode.",
  );
  program
    .command("probe")
    .description("check that models answer through a schema and stay read-only")
    .argument("[model...]", "OpenCode ids such as provider/model#variant (default: OpenCode's default model)")
    .option("--timeout <seconds>", "seconds to wait for each model", parseFloat, 300)
    .action(async (models: string[], flags: { timeout: number }) => {
      for (const model of models.length > 0 ? models : [undefined]) {
        const report = await probe(agent, { model, timeoutSeconds: flags.timeout, signal: interrupt.signal });
        console.log(format(model ?? "default model", report));
        if (!passed(report)) status = 1;
        if (interrupt.signal.aborted) break;
      }
    });
  program
    .command("review")
    .description("review the change between two commits of the repository in the current directory")
    .requiredOption("--config <file>", "JSON file that names the model for each role")
    .requiredOption("--base <ref>", "branch, tag or commit the change starts from")
    .option("--head <ref>", "branch, tag or commit to review", "HEAD")
    .option("--out <dir>", "where the report and saved steps go (default: review-orchestrator in the git directory)")
    .option("--timeout <seconds>", "seconds to wait for each model", parseFloat, 1800)
    .action(async (flags: ReviewFlags) => {
      const config = await loadConfig(flags.config);
      const repository = process.cwd();
      const gitDirectory = (await git(repository, "rev-parse", "--path-format=absolute", "--git-common-dir")).trim();
      const out = resolve(flags.out ?? join(gitDirectory, "review-orchestrator"));
      const target = await freeze(repository, flags.base, flags.head);
      try {
        const [base, head] = [target.base.slice(0, 12), target.head.slice(0, 12)];
        if (target.files.length === 0) {
          // Without this, a review of nothing would read as a clean review.
          throw new TargetError(`nothing to review: ${flags.head} (${head}) has no changes since ${flags.base} (${base}). Check out the branch to review, or name it with --head. Uncommitted edits are not reviewed.`);
        }
        console.error(`reviewing ${base}..${head}: ${target.files.length} ${target.files.length === 1 ? "file" : "files"} changed`);
        const bounded: Agent = (request) => agent({ ...request, timeoutSeconds: flags.timeout, signal: interrupt.signal });
        const result = await review(await prepare(target, config.prepare), config, stored(bounded, join(out, "steps"), target.head), console.error);
        const markdown = render(result, config.report);
        await mkdir(out, { recursive: true });
        await writeFile(join(out, "review.json"), `${JSON.stringify(result, null, 2)}\n`);
        await writeFile(join(out, "review.md"), markdown);
        console.log(markdown);
        if (!result.complete) status = 1;
      } finally {
        await release(repository, target);
      }
    });
  program
    .command("eval")
    .description("score one or more configs against a benchmark of changes with known issues")
    .requiredOption("--cases <file>", "benchmark file that lists the cases")
    .requiredOption("--config <file...>", "config files to compare")
    .requiredOption("--grader <model>", "model that matches claims to the known issues")
    .option("--group <name>", "only the cases of this group, such as tuning")
    .option("--quick", "only the cases marked quick")
    .option("--runs <count>", "times to review each case, since one case can give different findings each time", wholeNumber, 1)
    .option("--out <dir>", "where results, saved steps and fetched repositories go (default: results beside the cases file)")
    .option("--timeout <seconds>", "seconds to wait for each model", parseFloat, 1800)
    .action(async (flags: EvalFlags) => {
      const cases = await loadCases(flags.cases, flags);
      const out = resolve(flags.out ?? join(dirname(flags.cases), "results"));
      const bounded: Agent = (request) => agent({ ...request, timeoutSeconds: flags.timeout, signal: interrupt.signal });
      const runs: Run[] = await Promise.all(
        flags.config.map(async (file) => ({ name: basename(file, ".json"), config: await loadConfig(file), outcomes: [] })),
      );
      for (const run of runs) {
        for (const kase of cases) {
          for (let repeat = 1; repeat <= flags.runs; repeat++) {
            const outcome = await evaluate(kase, repeat, run.config, flags.grader, bounded, out);
            if (interrupt.signal.aborted) throw new OpencodeError("cancelled");
            run.outcomes.push(outcome);
            console.error(`${run.name} ${progress(kase, outcome, run.config)}`);
          }
        }
      }
      const table = scorecard(cases, runs);
      await mkdir(out, { recursive: true });
      await writeFile(join(out, "eval.json"), `${JSON.stringify(runs, null, 2)}\n`);
      await writeFile(join(out, "eval.md"), `${table}\n${details(cases, runs)}`);
      console.log(`${table}\nMissed issues and unchecked findings are listed in ${join(out, "eval.md")}`);
      if (runs.some((run) => run.outcomes.some((outcome) => outcome.error !== undefined))) status = 1;
    });
  try {
    await program.parseAsync(args, { from: "user" });
  } catch (error) {
    if (!(error instanceof OpencodeError || error instanceof ConfigError || error instanceof CaseError || error instanceof TargetError)) throw error;
    console.error(`error: ${error.message}`);
    status = 1;
  } finally {
    process.off("SIGINT", onInterrupt);
  }
  return status;
}

function wholeNumber(value: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new InvalidArgumentError("It must be a whole number of at least 1.");
  return number;
}

function format(model: string, report: Report): string {
  const lines = [`${model}: ${passed(report) ? "PASS" : "FAIL"} in ${report.seconds.toFixed(1)}s`];
  if (report.error !== undefined) {
    lines.push(`  error: ${report.error.replaceAll("\n", "\n    ")}`);
  } else {
    const answer = answered(report)
      ? "yes"
      : `no, expected token ${report.token}, got ${JSON.stringify(report.output)}`;
    lines.push(`  structured answer: ${answer}`, `  usage: ${JSON.stringify(report.usage)}`);
  }
  if (report.changed.length > 0) {
    lines.push(`  not read-only, changed: ${report.changed.join(", ")}`);
  } else if (report.error === undefined) {
    lines.push("  read-only: yes");
  }
  return lines.join("\n");
}
