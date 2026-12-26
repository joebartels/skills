/** The review as a graph. Each node is a stage from review.ts, and this file only wires them. */

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";

import type { Config } from "./config.ts";
import { type Agent, OpencodeError } from "./opencode.ts";
import { type Claim, type Decision, type DroppedClaim, investigate, pool, type PooledClaim, reconcile, type Review, VERDICTS, verify } from "./review.ts";
import type { Target } from "./target.ts";

const State = Annotation.Root({
  claims: Annotation<Claim[]>,
  pooled: Annotation<PooledClaim[]>,
  dropped: Annotation<DroppedClaim[]>,
  decisions: Annotation<Decision[]>,
  failures: Annotation<string[]>,
  review: Annotation<Review>,
});

/** Reviews the target. `log` receives one line as each stage finishes. */
export async function review(target: Target, config: Config, agent: Agent, log: (line: string) => void = () => {}): Promise<Review> {
  const timed = async <Value>(role: string, model: string, call: Promise<Value>, describe: (value: Value) => string) => {
    const start = Date.now();
    const value = await call;
    log(`${role} ${model}: ${describe(value)}, ${Math.round((Date.now() - start) / 1000)}s`);
    return value;
  };
  const graph = new StateGraph(State)
    .addNode("investigate", async () => {
      const results = await Promise.allSettled(
        config.investigators.map((model) => timed("investigate", model, investigate(agent, target, model), (found) => `${found.length} ${found.length === 1 ? "claim" : "claims"}`)),
      );
      // One investigator failing does not discard what the others found. The review is then incomplete.
      const failures = results.flatMap((result, index) => {
        if (result.status === "fulfilled") return [];
        if (!(result.reason instanceof OpencodeError) || results.every((other) => other.status === "rejected")) throw result.reason;
        return [`investigate ${config.investigators[index]}: ${result.reason.message}`];
      });
      failures.forEach((failure) => log(`failed ${failure}`));
      return { claims: results.flatMap((result) => (result.status === "fulfilled" ? result.value : [])), failures };
    })
    .addNode("pool", async (state) => {
      const result = await pool(target, state.claims);
      log(`pool: ${result.pooled.length} kept, ${result.dropped.length} dropped for evidence that was not found`);
      return result;
    })
    .addNode("verify", async (state) => {
      const { decisions, failures } = await timed("verify", config.verifier, verify(agent, target, state.pooled, config.verifier), (result) =>
        VERDICTS.map((verdict) => `${result.decisions.filter((decision) => decision.verdict === verdict).length} ${verdict}`)
          .filter((count) => !count.startsWith("0 "))
          .join(", ") || "no verdicts",
      );
      failures.forEach((failure) => log(`failed ${failure}`));
      return { decisions, failures: [...state.failures, ...failures] };
    })
    .addNode("reconcile", (state) => ({
      review: reconcile(target, state.pooled, state.dropped, state.decisions ?? [], state.failures),
    }))
    .addEdge(START, "investigate")
    .addEdge("investigate", "pool")
    // With nothing to verify, the verifier is not called.
    .addConditionalEdges("pool", (state) => (state.pooled.length > 0 ? "verify" : "reconcile"), ["verify", "reconcile"])
    .addEdge("verify", "reconcile")
    .addEdge("reconcile", END)
    .compile();
  return (await graph.invoke({})).review;
}
