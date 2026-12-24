import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { Command, Option } from "commander";

import { answered, passed, probe, type Report } from "./probe.ts";
import { PROVIDERS, type Provider } from "./providers.ts";

interface ProbeFlags {
  provider: string[];
  model?: string;
  effort?: string;
  timeout: number;
}

/** Runs the command line and returns the process exit status. */
export async function main(args: string[], providers: Record<string, Provider> = PROVIDERS): Promise<number> {
  let status = 0;
  const names = Object.keys(providers);
  const program = new Command("review-orchestrator").description(
    "Orchestrate code reviews on the Claude, Codex and Antigravity CLIs.",
  );
  program
    .command("probe")
    .description("check each provider CLI under the local sign-in")
    .addOption(new Option("--provider <name...>", "providers to check").choices(names).default(names, "all"))
    .option("--model <id>", "model to request instead of the CLI's default")
    .option("--effort <level>", "reasoning effort to request instead of the CLI's default")
    .option("--timeout <seconds>", "seconds to wait for each provider", parseFloat, 300)
    .action(async (flags: ProbeFlags) => {
      // One provider at a time: Google advises against parallel runs on a consumer sign-in.
      for (const name of flags.provider) {
        const report = await probe(providers[name]!, {
          model: flags.model,
          effort: flags.effort,
          timeoutSeconds: flags.timeout,
        });
        console.log(format(name, report, await version(name)));
        if (!passed(report)) status = 1;
      }
    });
  await program.parseAsync(args, { from: "user" });
  return status;
}

function format(name: string, report: Report, version: string): string {
  const lines = [`${name}: ${passed(report) ? "PASS" : "FAIL"} in ${report.seconds.toFixed(1)}s (${version})`];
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

async function version(command: string): Promise<string> {
  try {
    const { stdout } = await promisify(execFile)(command, ["--version"], { timeout: 30_000 });
    return stdout.trim().split("\n")[0] || "version unknown";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "not installed" : "version unknown";
  }
}
