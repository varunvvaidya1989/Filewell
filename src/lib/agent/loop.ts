import "server-only";
import { isStepCount, streamText, type ModelMessage, type ToolSet } from "ai";
import { agentLanguageModel, effort, fallbackModels } from "@/lib/llm";
import type { TurnState } from "./types";

/**
 * One agentic turn: streamText with this turn's tools. The loop stops when the model answers, when
 * the step cap is reached, or when the customer was handed to a person on WhatsApp. Once a write is
 * waiting for confirmation (or a turn-ending tool ran), and on the last allowed step, no tools are
 * offered, so the model's next step must be its reply to the customer. (Current Claude models return
 * text written before a tool call as progress notes, so the reply has to come after the tool.)
 */

export const AGENT_TIMEOUT = { totalMs: 45_000, stepMs: 25_000, toolMs: 12_000 };

export function runAgentLoop(o: {
  modelId: string;
  system: string;
  messages: ModelMessage[];
  tools: ToolSet;
  maxSteps: number;
  turn: TurnState;
  signal: AbortSignal;
}) {
  const fallbacks = fallbackModels();
  const names = Object.keys(o.tools);
  return streamText({
    model: agentLanguageModel(o.modelId),
    maxOutputTokens: 8000,
    reasoning: effort(),
    instructions: {
      role: "system",
      content: o.system,
      // Tools render before the system prompt, so this breakpoint caches both (stable between turns).
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    },
    messages: o.messages,
    tools: o.tools,
    stopWhen: [isStepCount(o.maxSteps), () => o.turn.handoff],
    prepareStep: ({ stepNumber }) =>
      stepNumber >= o.maxSteps - 1 || o.turn.proposed !== null || o.turn.ended ? { activeTools: [] as typeof names } : undefined,
    timeout: AGENT_TIMEOUT,
    providerOptions: fallbacks.length ? { gateway: { models: fallbacks } } : undefined,
    abortSignal: o.signal,
  });
}
