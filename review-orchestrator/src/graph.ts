/** The review as a graph. Each node is a stage from review.ts, and this file only wires them. */

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";

import type { Config } from "./config.ts";
import { type Agent, OpencodeError } from "./opencode.ts";
import { type Claim, type Decision, type DroppedClaim, investigate, merge, pool, type PooledClaim, rate, reconcile, type Review, validate, VERDICTS, verify } from "./review.ts";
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
  const timed = async <Value>(role: string, model: string, call: Promise<Value[]>, describe: (values: Value[]) => string) => {
    const start = Date.now();
    const values = await call;
    log(`${role} ${model}: ${describe(values)}, ${Math.round((Date.now() - start) / 1000)}s`);
    return values;
  };
  const tally = (decisions: Decision[]) =>
    VERDICTS.map((verdict) => `${decisions.filter((decision) => decision.verdict === verdict).length} ${verdict}`)
      .filter((count) => !count.startsWith("0 "))
      .join(", ") || "no verdicts";
  // Reviewers rate their own claims, code merges them and a validator may drop some. Investigators leave the rating to the verifier.
  const { role, models, ask, judge } =
    "reviewers" in config
      ? {
          role: "review",
          models: config.reviewers,
          ask: rate,
          judge: async (claims: PooledClaim[]) => {
            const decisions = merge(claims);
            log(`merge: ${tally(decisions)}`);
            if (!config.validator) return decisions;
            return timed("validate", config.validator, validate(agent, target, claims, decisions, config.validator), tally);
          },
        }
      : {
          role: "investigate",
          models: config.investigators,
          ask: investigate,
          judge: (claims: PooledClaim[]) => timed("verify", config.verifier, verify(agent, target, claims, config.verifier), tally),
        };
  const graph = new StateGraph(State)
    .addNode("investigate", async () => {
      const results = await Promise.allSettled(
        models.map((model) => timed(role, model, ask(agent, target, model), (found) => `${found.length} ${found.length === 1 ? "claim" : "claims"}`)),
      );
      // One model failing does not discard what the others found. The review is then incomplete.
      const failures = results.flatMap((result, index) => {
        if (result.status === "fulfilled") return [];
        if (!(result.reason instanceof OpencodeError) || results.every((other) => other.status === "rejected")) throw result.reason;
        return [`${role} ${models[index]}: ${result.reason.message}`];
      });
      failures.forEach((failure) => log(`failed ${failure}`));
      return { claims: results.flatMap((result) => (result.status === "fulfilled" ? result.value : [])), failures };
    })
    .addNode("pool", async (state) => {
      const result = await pool(target, state.claims);
      log(`pool: ${result.pooled.length} kept, ${result.dropped.length} dropped for evidence that was not found`);
      return result;
    })
    .addNode("judge", async (state) => ({ decisions: await judge(state.pooled) }))
    .addNode("reconcile", (state) => ({
      review: reconcile(target, state.pooled, state.dropped, state.decisions ?? [], state.failures),
    }))
    .addEdge(START, "investigate")
    .addEdge("investigate", "pool")
    // With no claim to judge, the verifier is not called.
    .addConditionalEdges("pool", (state) => (state.pooled.length > 0 ? "judge" : "reconcile"), ["judge", "reconcile"])
    .addEdge("judge", "reconcile")
    .addEdge("reconcile", END)
    .compile();
  return (await graph.invoke({})).review;
}
