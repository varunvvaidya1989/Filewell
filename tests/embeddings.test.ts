import { afterEach, describe, expect, it } from "vitest";
import { activeEmbedder, minScore } from "@/lib/embeddings";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("embedder settings", () => {
  it("uses the local embedder without a gateway key", () => {
    delete process.env.AI_GATEWAY_API_KEY;
    expect(activeEmbedder()).toBe("local");
    expect(minScore("local")).toBe(0.05);
  });

  it("defaults to Gemini at 768 dimensions with its own cut-off", () => {
    process.env.AI_GATEWAY_API_KEY = "test";
    delete process.env.AI_GATEWAY_EMBEDDING_MODEL;
    expect(activeEmbedder()).toBe("gateway:google/gemini-embedding-001@768");
    expect(minScore(activeEmbedder())).toBe(0.52);
  });

  it("keeps OpenAI's lower cut-off and older index ids", () => {
    process.env.AI_GATEWAY_API_KEY = "test";
    process.env.AI_GATEWAY_EMBEDDING_MODEL = "openai/text-embedding-3-small";
    expect(activeEmbedder()).toBe("gateway:openai/text-embedding-3-small");
    expect(minScore("gateway:openai/text-embedding-3-small")).toBe(0.2);
  });

  it("lets AI_GATEWAY_EMBEDDING_MIN_SCORE override the cut-off", () => {
    process.env.AI_GATEWAY_EMBEDDING_MIN_SCORE = "0.6";
    expect(minScore("gateway:google/gemini-embedding-001@768")).toBe(0.6);
  });
});
