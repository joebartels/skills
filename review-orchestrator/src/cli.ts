import { Command } from "commander";

import { type Agent, opencode } from "./opencode.ts";
import { answered, passed, probe, type Report } from "./probe.ts";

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
  try {
    await program.parseAsync(args, { from: "user" });
  } finally {
    process.off("SIGINT", onInterrupt);
  }
  return status;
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
