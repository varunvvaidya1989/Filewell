import "server-only";
import crypto from "node:crypto";
import { guardedFetch, NetError } from "@/lib/net";

/**
 * A small MCP client (JSON-RPC over Streamable HTTP) for owner-supplied servers (Phase 4).
 * Every request goes through guardedFetch: https only, no private or metadata addresses (DNS pinned),
 * no redirects, capped responses. Servers may answer with JSON or a single SSE stream; both are read.
 *
 * Kept small on purpose: the presets we support are stateless (no session needed), and the model never
 * talks to the server directly. Tools are called by Filewell code with Filewell-written inputs.
 */

export const MCP_PROTOCOL_VERSION = "2025-06-18";

export class McpError extends Error {
  constructor(
    /** network: unreachable/timeout; http: non-2xx; rpc: JSON-RPC error; protocol: unreadable reply; tool: the tool reported an error. */
    public kind: "network" | "redirect" | "http" | "rpc" | "protocol" | "tool",
    message: string,
    public status = 0,
    public code?: number,
    public data?: unknown,
  ) {
    super(message);
    this.name = "McpError";
  }
  /** The server refused our credentials. */
  get authFailed() {
    return this.status === 401 || this.status === 403;
  }
  /** Worth counting against the connection's health (the server, not our request, is the problem). */
  get serverFault() {
    return this.kind === "network" || this.kind === "protocol" || this.status >= 500 || this.status === 429;
  }
}

export type McpTool = { name: string; description?: string; inputSchema?: unknown; annotations?: Record<string, unknown> };

type Opts = { timeoutMs?: number; maxBytes?: number; sessionId?: string; signal?: AbortSignal; headers?: Record<string, string> };

/** One JSON-RPC message from a JSON body or an SSE stream (the response with our id). */
type RpcErr = { code: number; message?: string; description?: string; data?: unknown };

function readMessage(contentType: string, text: string, id: string): { result?: unknown; error?: RpcErr } {
  const parse = (s: string) => JSON.parse(s) as { id?: unknown; result?: unknown; error?: RpcErr };
  if (contentType.includes("text/event-stream")) {
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      try {
        const m = parse(data);
        if (m.id === id) return m;
      } catch {
        /* keep looking */
      }
    }
    throw new McpError("protocol", "No reply in the event stream");
  }
  try {
    return parse(text);
  } catch {
    throw new McpError("protocol", "The server's reply isn't JSON");
  }
}

/** Sends one JSON-RPC request and returns its result. */
export async function rpc<T = unknown>(url: string, method: string, params: unknown, opts: Opts = {}): Promise<{ result: T; sessionId?: string }> {
  const id = crypto.randomUUID();
  let res;
  try {
    res = await guardedFetch(
      url,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": MCP_PROTOCOL_VERSION,
          ...(opts.sessionId ? { "mcp-session-id": opts.sessionId } : {}),
          ...opts.headers,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      },
      { timeoutMs: opts.timeoutMs ?? 10_000, maxBytes: opts.maxBytes ?? 1_000_000, signal: opts.signal },
    );
  } catch (e) {
    if (e instanceof NetError) throw new McpError(e.code === "redirect" ? "redirect" : "network", e.message);
    throw e;
  }
  const ct = res.headers.get("content-type") || "";
  // A JSON-RPC error can come with a 4xx (Shopify sends 422 for profile problems): read it if it's there.
  let msg: ReturnType<typeof readMessage> | null = null;
  try {
    msg = readMessage(ct, res.text, id);
  } catch (e) {
    if (res.status >= 200 && res.status < 300) throw e;
  }
  // Some servers put a plain REST error ({error: {description}}) on a 401: still an error, keep the status.
  if (msg?.error && typeof msg.error === "object") throw new McpError("rpc", String(msg.error.message || msg.error.description || "Error").slice(0, 300), res.status, msg.error.code, msg.error.data);
  if (res.status < 200 || res.status >= 300) throw new McpError("http", `HTTP ${res.status}`, res.status);
  if (!msg || !("result" in msg)) throw new McpError("protocol", "The reply has no result");
  return { result: msg.result as T, sessionId: res.headers.get("mcp-session-id") || undefined };
}

export async function initialize(url: string, opts: Opts = {}) {
  const { result, sessionId } = await rpc<{ protocolVersion?: string; serverInfo?: { name?: string; version?: string }; capabilities?: Record<string, unknown> }>(
    url,
    "initialize",
    { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "filewell", version: "1" } },
    opts,
  );
  return { ...result, sessionId };
}

/** Every tool the server lists (follows pagination, at most 10 pages). */
export async function listTools(url: string, opts: Opts = {}): Promise<McpTool[]> {
  const out: McpTool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const { result } = await rpc<{ tools?: McpTool[]; nextCursor?: string }>(url, "tools/list", cursor ? { cursor } : {}, { maxBytes: 2_000_000, ...opts });
    for (const t of result.tools || []) if (t && typeof t.name === "string") out.push(t);
    cursor = result.nextCursor;
    if (!cursor) break;
  }
  return out;
}

/** Calls a tool and returns its structured result (structuredContent, or the JSON in its first text block). */
export async function callTool<T = unknown>(url: string, name: string, args: unknown, opts: Opts = {}): Promise<T> {
  const { result } = await rpc<{ content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean }>(url, "tools/call", { name, arguments: args }, opts);
  const text = result.content?.find((c) => c.type === "text")?.text;
  if (result.isError) throw new McpError("tool", (text || "The tool reported an error").slice(0, 300));
  if (result.structuredContent !== undefined) return result.structuredContent as T;
  if (text === undefined) throw new McpError("protocol", "The tool returned no content");
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}

/** JSON with sorted keys, so the same definition always hashes the same. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** What a tool is, for drift detection: its name, description, input schema and annotations. */
export function toolFingerprint(t: McpTool): string {
  return crypto.createHash("sha256").update(stable({ name: t.name, description: t.description ?? "", inputSchema: t.inputSchema ?? null, annotations: t.annotations ?? null })).digest("hex");
}
