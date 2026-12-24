/** The review as a graph. Each node is a stage from review.ts, and this file only wires them. */

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";

import type { Config } from "./config.ts";
import type { Agent } from "./opencode.ts";
import { type Claim, type Decision, type DroppedClaim, investigate, pool, type PooledClaim, reconcile, type Review, verify } from "./review.ts";
import type { Target } from "./target.ts";

const State = Annotation.Root({
  claims: Annotation<Claim[]>,
  pooled: Annotation<PooledClaim[]>,
  dropped: Annotation<DroppedClaim[]>,
  decisions: Annotation<Decision[]>,
  review: Annotation<Review>,
});

export async function review(target: Target, config: Config, agent: Agent): Promise<Review> {
  const graph = new StateGraph(State)
    .addNode("investigate", async () => {
      const claims = await Promise.all(config.investigators.map((model) => investigate(agent, target, model)));
      return { claims: claims.flat() };
    })
    .addNode("pool", (state) => pool(target, state.claims))
    .addNode("verify", async (state) => ({ decisions: await verify(agent, target, state.pooled, config.verifier) }))
    .addNode("reconcile", (state) => ({
      review: reconcile(target, state.pooled, state.dropped, state.decisions ?? []),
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
