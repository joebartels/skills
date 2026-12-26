/** The review as a graph. Each node is a stage from review.ts, and this file only wires them. */

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";

import type { Config } from "./config.ts";
import { type Agent, OpencodeError } from "./opencode.ts";
import { type Claim, type DroppedClaim, inspect, type JudgedClaim, merge, pool, type PooledClaim, type Review, validate, VERDICTS } from "./review.ts";
import type { Target } from "./target.ts";

const State = Annotation.Root({
  claims: Annotation<Claim[]>,
  pooled: Annotation<PooledClaim[]>,
  dropped: Annotation<DroppedClaim[]>,
  judged: Annotation<JudgedClaim[]>,
  failures: Annotation<string[]>,
});

/** Reviews the target. `log` receives one line as each stage finishes. */
export async function review(target: Target, config: Config, agent: Agent, log: (line: string) => void = () => {}): Promise<Review> {
  const timed = async <Value>(role: string, model: string, call: Promise<Value[]>, describe: (values: Value[]) => string) => {
    const start = Date.now();
    const values = await call;
    log(`${role} ${model}: ${describe(values)}, ${Math.round((Date.now() - start) / 1000)}s`);
    return values;
  };
  const tally = (claims: JudgedClaim[]) =>
    VERDICTS.map((verdict) => `${claims.filter((claim) => claim.verdict === verdict).length} ${verdict}`)
      .filter((count) => !count.startsWith("0 "))
      .join(", ") || "no claims";
  const graph = new StateGraph(State)
    .addNode("inspect", async () => {
      const results = await Promise.allSettled(
        config.reviewers.map((model) => timed("review", model, inspect(agent, target, model), (found) => `${found.length} ${found.length === 1 ? "claim" : "claims"}`)),
      );
      // One reviewer failing does not discard what the others found. The review is then incomplete.
      const failures = results.flatMap((result, index) => {
        if (result.status === "fulfilled") return [];
        if (!(result.reason instanceof OpencodeError) || results.every((other) => other.status === "rejected")) throw result.reason;
        return [`review ${config.reviewers[index]}: ${result.reason.message}`];
      });
      failures.forEach((failure) => log(`failed ${failure}`));
      return { claims: results.flatMap((result) => (result.status === "fulfilled" ? result.value : [])), failures };
    })
    .addNode("pool", async (state) => {
      const result = await pool(target, state.claims);
      log(`pool: ${result.pooled.length} kept, ${result.dropped.length} dropped for evidence that was not found`);
      return result;
    })
    .addNode("merge", async (state) => {
      const judged = merge(state.pooled);
      log(`merge: ${tally(judged)}`);
      // The validator is optional, and is not called when there is nothing to validate.
      const { validator } = config;
      if (!validator || judged.length === 0) return { judged };
      return { judged: await timed("validate", validator, validate(agent, target, judged, validator), tally) };
    })
    .addEdge(START, "inspect")
    .addEdge("inspect", "pool")
    .addEdge("pool", "merge")
    .addEdge("merge", END)
    .compile();
  const { judged, dropped, failures } = await graph.invoke({});
  return { base: target.base, head: target.head, complete: failures.length === 0, claims: judged, dropped, failures };
}
