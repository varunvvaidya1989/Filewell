import { describe, expect, it } from "vitest";
import { can, checkAssistant, parsePermissions, tabsFor, type AccessContext, type Permission } from "@/lib/access";
import { grant, makeUser, seed } from "./helpers";

const ctx = (grants: Permission[], who: Partial<Pick<AccessContext, "isOwner" | "isAdmin">> = {}): AccessContext => ({
  isOwner: !!who.isOwner,
  isAdmin: !!who.isAdmin,
  grants: new Set(grants),
});

describe("can()", () => {
  const all: Permission[] = ["manage", "knowledge", "inbox", "reply"];

  it("lets owners and admins do everything", () => {
    for (const p of all) {
      expect(can(ctx([], { isOwner: true }), p)).toBe(true);
      expect(can(ctx([], { isAdmin: true }), p)).toBe(true);
    }
  });

  it("denies everything without grants", () => {
    for (const p of all) expect(can(ctx([]), p)).toBe(false);
  });

  it("gives each grant only what it names", () => {
    expect(can(ctx(["knowledge"]), "knowledge")).toBe(true);
    expect(can(ctx(["knowledge"]), "inbox")).toBe(false);
    expect(can(ctx(["knowledge"]), "reply")).toBe(false);
    expect(can(ctx(["knowledge"]), "manage")).toBe(false);
    expect(can(ctx(["inbox"]), "reply")).toBe(false);
    expect(can(ctx(["inbox"]), "knowledge")).toBe(false);
  });

  it("treats reply as including inbox", () => {
    expect(can(ctx(["reply"]), "inbox")).toBe(true);
    expect(can(ctx(["reply"]), "knowledge")).toBe(false);
  });

  it("treats manage as including everything", () => {
    for (const p of all) expect(can(ctx(["manage"]), p)).toBe(true);
  });
});

describe("parsePermissions()", () => {
  it("ignores unknown values, blanks and whitespace", () => {
    expect([...parsePermissions(" knowledge, inbox ,owner,,ADMIN")].sort()).toEqual(["inbox", "knowledge"]);
    expect(parsePermissions(null).size).toBe(0);
    expect(parsePermissions("").size).toBe(0);
  });
});

describe("tabsFor()", () => {
  it("shows a knowledge-only client the playground and knowledge tabs", () => {
    expect(tabsFor(ctx(["knowledge"]))).toEqual({ playground: true, knowledge: true, inbox: false, manage: false });
  });
  it("shows an inbox-only client just the inbox", () => {
    expect(tabsFor(ctx(["inbox"]))).toEqual({ playground: false, knowledge: false, inbox: true, manage: false });
  });
  it("shows owners every tab", () => {
    expect(tabsFor(ctx([], { isOwner: true }))).toEqual({ playground: true, knowledge: true, inbox: true, manage: true });
  });
});

describe("checkAssistant()", () => {
  it("allows the owner and admins", () => {
    const { owner, assistantId } = seed();
    const admin = makeUser({ role: "admin" });
    expect(checkAssistant(owner, assistantId, "manage").ok).toBe(true);
    expect(checkAssistant(admin, assistantId, "manage").ok).toBe(true);
  });

  it("hides the assistant from users with no access", () => {
    const { assistantId } = seed();
    const stranger = makeUser();
    expect(checkAssistant(stranger, assistantId)).toEqual({ ok: false, reason: "not_found" });
    expect(checkAssistant(stranger, assistantId, "knowledge")).toEqual({ ok: false, reason: "not_found" });
  });

  it("reports missing assistants as not found", () => {
    const { owner } = seed();
    expect(checkAssistant(owner, "ast_doesnotexist")).toEqual({ ok: false, reason: "not_found" });
  });

  it("enforces a client's grants and says forbidden for the rest", () => {
    const { assistantId } = seed();
    const client = makeUser();
    grant(client, assistantId, ["knowledge"]);
    expect(checkAssistant(client, assistantId).ok).toBe(true);
    expect(checkAssistant(client, assistantId, "knowledge").ok).toBe(true);
    expect(checkAssistant(client, assistantId, "inbox")).toEqual({ ok: false, reason: "forbidden" });
    expect(checkAssistant(client, assistantId, "manage")).toEqual({ ok: false, reason: "forbidden" });
  });

  it("scopes grants to one assistant", () => {
    const a = seed();
    const b = seed();
    const client = makeUser();
    grant(client, a.assistantId, ["manage"]);
    expect(checkAssistant(client, a.assistantId, "manage").ok).toBe(true);
    expect(checkAssistant(client, b.assistantId)).toEqual({ ok: false, reason: "not_found" });
  });

  it("drops access when the grant is emptied", () => {
    const { assistantId } = seed();
    const client = makeUser();
    grant(client, assistantId, []);
    expect(checkAssistant(client, assistantId)).toEqual({ ok: false, reason: "not_found" });
  });
});
