"use client";

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init || {};
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { "Content-Type": "application/json", ...(rest.headers || {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const { error, field } = data as { error?: string; field?: string };
    throw Object.assign(new Error(error || `Request failed (${res.status})`), { field });
  }
  return data as T;
}

export type ChatEvent =
  | { type: "meta"; conversationId: string; sources: { documentId: string; title: string; content: string }[]; demo: boolean }
  | { type: "text"; text: string }
  | { type: "replace"; text: string }
  | { type: "guard"; stage: "input" | "output"; verdict: string; reason: string }
  | { type: "handoff" }
  // Agentic mode (input/output only in the dashboard playground).
  | { type: "tool_call"; id: string; tool: string; title: string; kind: "read" | "write"; input?: unknown }
  | { type: "tool_result"; id: string; tool: string; status: string; summary?: string; output?: unknown }
  | { type: "identity_request"; method: string; reason: string }
  | { type: "confirm_request"; card: ChatConfirmCard }
  | { type: "confirm_resolved"; id: string; status: "committed" | "declined" | "expired" | "failed" }
  | { type: "done"; messageId: string }
  | { type: "error"; error: string };

/** A summary the customer confirms before the assistant changes something (see src/lib/agent/types.ts). */
export type ChatConfirmCard = {
  id: string;
  title: string;
  fields: { label: string; value: string }[];
  note?: string;
  expiresAt: number;
  actions: { id: "yes" | "no"; label: string }[];
};

/** POSTs to a chat endpoint and yields NDJSON events as they stream in. */
export async function* streamChat(url: string, body: unknown, signal?: AbortSignal): AsyncGenerator<ChatEvent> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    yield { type: "error", error: (data as { error?: string }).error || `Request failed (${res.status})` };
    return;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line) as ChatEvent;
    }
  }
  if (buf.trim()) yield JSON.parse(buf) as ChatEvent;
}
