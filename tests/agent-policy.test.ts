/**
 * Pure parts of the agent: the confirmation card, result cleaning and capping, quick yes/no
 * detection, the registry's hard rule, and the policy layer's limits.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { db } from "@/lib/db";
import { buildCard, cardFields, cardText, maskPhone, MAX_FIELDS } from "@/lib/agent/confirm-card";
import { capResult, runTool, sanitize } from "@/lib/agent/policy";
import { quickDecision } from "@/lib/agent/confirm";
import { effectiveMeta } from "@/lib/agent/registry";
import type { ToolContext, ToolMeta, ToolProvider, TurnState } from "@/lib/agent/types";
import { seed } from "./helpers";

const meta = (over: Partial<ToolMeta> = {}): ToolMeta => ({
  key: "test.thing",
  name: "thing",
  provider: "builtin",
  title: "Do the thing",
  description: "",
  input: z.object({ a: z.string() }),
  kind: "read",
  risk: "low",
  confirm: false,
  needsIdentity: "none",
  timeoutMs: 1000,
  maxResultChars: 1000,
  maxCallsPerConversation: 2,
  ...over,
});

describe("confirmation card", () => {
  const schema = z.object({
    guests: z.number().meta({ title: "Guests" }),
    start: z.string().meta({ title: "Time", format: "date-time", "x-filewell-order": 1 }),
    amount: z.number().meta({ "x-filewell-unit": "paise" }),
    customer_phone: z.string().meta({ "x-filewell-format": "phone" }),
    secret: z.string().optional().meta({ "x-filewell-hidden": true }),
    idempotency_key: z.string().optional(),
    vip: z.boolean().optional(),
  });

  it("orders, labels and formats fields from the schema", () => {
    const fields = cardFields(
      schema,
      { guests: 4, start: "2026-12-06T13:00:00Z", amount: 149900, customer_phone: "919876543210", secret: "x", idempotency_key: "k", vip: true },
      "en",
      "Asia/Kolkata",
    );
    expect(fields).toEqual([
      { label: "Time", value: expect.stringMatching(/Sun.*6 Dec.*6:30\s?pm/i) }, // 13:00 UTC is 6:30 pm IST on Sunday 6 Dec
      { label: "Guests", value: "4" },
      { label: "Amount", value: "₹1,499" },
      { label: "Customer phone", value: "+91 98765 •••10" },
      { label: "Vip", value: "Yes" },
    ]);
  });

  it("caps the number of fields", () => {
    const wide = z.object(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}`, z.string()])));
    const fields = cardFields(wide, Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}`, "v"])), "en", "Asia/Kolkata");
    expect(fields).toHaveLength(MAX_FIELDS);
    expect(fields.at(-1)!.value).toBe("and 5 more details");
  });

  it("uses the provider's own summary when given, and localised buttons", () => {
    const card = buildCard({
      id: "cfm_1",
      meta: meta({ input: schema }),
      input: { guests: 2 },
      prepared: { card: { title: "Haircut with Priya", note: "Cancel up to 4 hours before." } },
      locale: "hi",
      timeZone: "Asia/Kolkata",
      expiresAt: 1,
    });
    expect(card.title).toBe("Haircut with Priya");
    expect(card.actions.map((a) => a.label)).toEqual(["पुष्टि करें", "बदलें"]);
    expect(cardText(card)).toContain("Cancel up to 4 hours before.");
  });

  it("masks phone numbers", () => {
    expect(maskPhone("+91 98765 43210")).toBe("+91 98765 •••10");
    expect(maskPhone("12")).toBe("12");
  });
});

describe("results and decisions", () => {
  it("strips invisible characters and caps long strings", () => {
    expect(sanitize({ a: "hi​there‮", b: ["x\u0000"] })).toEqual({ a: "hithere", b: ["x"] });
    expect(String(sanitize("x".repeat(5000))).length).toBeLessThan(2100);
  });

  it("fits a result into the size limit by trimming long lists", () => {
    const capped = capResult({ rows: Array.from({ length: 200 }, (_, i) => ({ i, text: "row".repeat(10) })) }, 2000) as { rows: unknown[]; truncated: boolean };
    expect(JSON.stringify(capped).length).toBeLessThanOrEqual(2000);
    expect(capped.truncated).toBe(true);
    expect(capped.rows.length).toBeGreaterThan(0);
  });

  it("recognises short yes and no replies in English, Hinglish and Hindi", () => {
    for (const y of ["yes", "Haan", "ok!", "theek hai", "हाँ", "👍"]) expect(quickDecision(y)).toBe("yes");
    for (const n of ["no", "Nahi", "cancel", "नहीं"]) expect(quickDecision(n)).toBe("no");
    for (const o of ["yes but at 6pm", "is there parking?", "haan, kal ke liye"]) expect(quickDecision(o)).toBeNull();
  });

  it("a high-risk write always needs confirmation, whatever its settings say", () => {
    expect(effectiveMeta(meta({ kind: "write", risk: "high", confirm: false })).confirm).toBe(true);
    expect(effectiveMeta(meta({ kind: "write", risk: "low", confirm: false })).confirm).toBe(false);
  });
});

describe("policy limits", () => {
  function ctx(): { ctx: ToolContext; turn: TurnState } {
    const f = seed();
    const assistant = db().prepare("SELECT * FROM assistants WHERE id = ?").get(f.assistantId) as ToolContext["assistant"];
    const conversation = db().prepare("SELECT * FROM conversations WHERE id = ?").get(f.widgetConv) as ToolContext["conversation"];
    return {
      ctx: { assistant, conversation, channel: "widget", identity: null, locale: "en", timezone: "Asia/Kolkata", now: Date.now(), signal: new AbortController().signal, turnId: "trn_1", playground: false },
      turn: { turnId: "trn_1", evidence: [], activity: [], proposed: null, ended: false, handoff: false, emit: () => {} },
    };
  }
  const provider = (calls: string[]): ToolProvider => ({
    id: "builtin",
    listTools: () => [],
    execute: async (_m, input) => {
      calls.push(String(input.a));
      return { ok: true, data: { echo: input.a }, text: String(input.a) };
    },
  });

  it("rejects input that doesn't match the schema, without running the tool", async () => {
    const { ctx: c, turn } = ctx();
    const calls: string[] = [];
    const r = await runTool(meta(), provider(calls), { a: 5 }, c, Promise.resolve(), turn, "call_1");
    expect(r).toMatchObject({ status: "error", code: "invalid_input" });
    expect(calls).toEqual([]);
  });

  it("limits calls per conversation", async () => {
    const { ctx: c, turn } = ctx();
    const calls: string[] = [];
    const run = (i: number) => runTool(meta(), provider(calls), { a: `x${i}` }, c, Promise.resolve(), turn, `call_${i}`);
    expect((await run(1)).status).toBe("ok");
    expect((await run(2)).status).toBe("ok");
    expect(await run(3)).toMatchObject({ status: "error", code: "rate_limited" });
    expect(calls).toEqual(["x1", "x2"]);
  });

  it("waits for the input gate and runs nothing when it is closed", async () => {
    const { ctx: c, turn } = ctx();
    const calls: string[] = [];
    const blocked = Promise.reject(new Error("blocked"));
    blocked.catch(() => {});
    await expect(runTool(meta(), provider(calls), { a: "x" }, c, blocked, turn, "call_1")).rejects.toMatchObject({ name: "TurnBlocked" });
    expect(calls).toEqual([]);
  });
});
