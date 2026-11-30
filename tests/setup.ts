import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Each test file gets its own throwaway database, and no AI keys, so chat runs in demo mode
// and embeddings use the built-in local embedder (no network calls).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "filewell-test-"));
process.env.DATABASE_PATH = path.join(dir, "test.db");
delete process.env.AI_GATEWAY_API_KEY;
