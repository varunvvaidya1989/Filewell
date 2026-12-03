import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, now, type User } from "@/lib/db";
import { seed } from "./helpers";

let signedIn: User | null = null;
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, currentUser: async () => signedIn };
});

const metaRoute = await import("@/app/api/widget/[key]/meta/route");
const widgetChatRoute = await import("@/app/api/widget/[key]/chat/route");
const assistantRoute = await import("@/app/api/assistants/[id]/route");
const translateRoute = await import("@/app/api/assistants/[id]/translate-welcome/route");

const keyOf = (assistantId: string) => (db().prepare("SELECT public_key FROM assistants WHERE id = ?").get(assistantId) as { public_key: string }).public_key;
const row = (assistantId: string) => db().prepare("SELECT * FROM assistants WHERE id = ?").get(assistantId) as Record<string, string>;
const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
const patch = (body: unknown) =>
  new Request("http://test.local/x", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const widgetPost = (key: string, lang: string, ip: string) =>
  widgetChatRoute.POST(
    new Request(`http://test.local/api/widget/${key}/chat?lang=${lang}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ visitorId: "visitor-12345", message: "hello" }),
    }),
    params({ key }),
  );

beforeEach(() => {
  signedIn = null;
});

describe("widget chat request", () => {
  it("accepts a card answer with a real card id (cfm_ + letters and digits)", async () => {
    const f = seed();
    const key = keyOf(f.assistantId);
    const res = await widgetChatRoute.POST(
      new Request(`http://test.local/api/widget/${key}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.9" },
        body: JSON.stringify({ visitorId: "visitor-12345", message: "Confirm", confirm: { id: "cfm_k3j9x0a1b2c3d4e5", decision: "yes" } }),
      }),
      params({ key }),
    );
    await res.text();
    expect(res.status).toBe(200);
  });
});

describe("launcher text (meta)", () => {
  async function meta(key: string, lang?: string) {
    const res = await metaRoute.GET(new Request(`http://test.local/api/widget/${key}/meta${lang ? `?lang=${encodeURIComponent(lang)}` : ""}`), params({ key }));
    return (await res.json()) as { lang: string; text: Record<string, string> };
  }

  it("follows the visitor's browser language", async () => {
    const f = seed();
    db().prepare("UPDATE assistants SET brand_name = 'CareNest' WHERE id = ?").run(f.assistantId);
    const m = await meta(keyOf(f.assistantId), "hi-IN,en");
    expect(m.lang).toBe("hi");
    expect(m.text.teaser).toBe("नमस्ते, मैं Tess हूँ — CareNest की ओर से AI सहायक 👋 कुछ भी पूछिए!");
    expect(m.text.chatWith).toBe("Tess से चैट करें");
  });

  it("uses a fixed language set on the assistant", async () => {
    const f = seed();
    db().prepare("UPDATE assistants SET widget_language = 'ta' WHERE id = ?").run(f.assistantId);
    expect((await meta(keyOf(f.assistantId), "hi-IN,en")).lang).toBe("ta");
  });

  it("falls back to English", async () => {
    const f = seed();
    const m = await meta(keyOf(f.assistantId), "fr-FR");
    expect(m.lang).toBe("en");
    expect(m.text.teaser).toContain("Ask me anything!");
  });
});

describe("widget chat errors are in the visitor's language", () => {
  it("rate limit", async () => {
    const f = seed();
    const key = keyOf(f.assistantId);
    let res: Response | null = null;
    for (let i = 0; i < 21; i++) res = await widgetPost(key, "hi", "198.51.100.7");
    expect(res!.status).toBe(429);
    expect(((await res!.json()) as { error: string }).error).toBe("बहुत ज़्यादा संदेश — कृपया एक मिनट रुकें।");
  });

  it("monthly limit reached", async () => {
    const f = seed();
    db().prepare("UPDATE users SET plan = 'free' WHERE id = ?").run(f.owner.id);
    const ins = db().prepare("INSERT INTO usage_events (user_id, month, kind, created_at) VALUES (?, ?, 'message', ?)");
    const month = new Date().toISOString().slice(0, 7);
    for (let i = 0; i < 100; i++) ins.run(f.owner.id, month, now());
    const res = await widgetPost(keyOf(f.assistantId), "ta", "198.51.100.8");
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe("இந்த உதவியாளர் தற்காலிகமாக கிடைக்கவில்லை. பிறகு மீண்டும் முயற்சிக்கவும்.");
  });

  it("ignores unknown language codes", async () => {
    const f = seed();
    db().prepare("UPDATE assistants SET widget_enabled = 0 WHERE id = ?").run(f.assistantId);
    const res = await widgetPost(keyOf(f.assistantId), "xx", "198.51.100.9");
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe("This assistant isn't available right now.");
  });
});

describe("language settings", () => {
  it("saves the widget language and validates it", async () => {
    const f = seed();
    signedIn = f.owner;
    expect((await assistantRoute.PATCH(patch({ widget_language: "gu" }), params({ id: f.assistantId }))).status).toBe(200);
    expect(row(f.assistantId).widget_language).toBe("gu");
    expect((await assistantRoute.PATCH(patch({ widget_language: "fr" }), params({ id: f.assistantId }))).status).toBe(400);
  });

  it("saves translations and rejects unknown languages or overly long text", async () => {
    const f = seed();
    signedIn = f.owner;
    const ok = await assistantRoute.PATCH(patch({ welcome_translations: { hi: "नमस्ते!", ta: "வணக்கம்!" } }), params({ id: f.assistantId }));
    expect(ok.status).toBe(200);
    expect(JSON.parse(row(f.assistantId).welcome_translations)).toEqual({ hi: "नमस्ते!", ta: "வணக்கம்!" });
    expect((await assistantRoute.PATCH(patch({ welcome_translations: { fr: "Bonjour" } }), params({ id: f.assistantId }))).status).toBe(400);
    expect((await assistantRoute.PATCH(patch({ welcome_translations: { en: "Hello" } }), params({ id: f.assistantId }))).status).toBe(400);
    expect((await assistantRoute.PATCH(patch({ welcome_translations: { hi: "x".repeat(501) } }), params({ id: f.assistantId }))).status).toBe(400);
  });

  it("clears translations when the welcome message changes", async () => {
    const f = seed();
    signedIn = f.owner;
    await assistantRoute.PATCH(patch({ welcome_translations: { hi: "नमस्ते!" } }), params({ id: f.assistantId }));
    // Saving the same welcome message keeps them.
    await assistantRoute.PATCH(patch({ welcome_message: row(f.assistantId).welcome_message }), params({ id: f.assistantId }));
    expect(JSON.parse(row(f.assistantId).welcome_translations)).toEqual({ hi: "नमस्ते!" });
    // A new welcome message clears them.
    await assistantRoute.PATCH(patch({ welcome_message: "Welcome to CareNest!" }), params({ id: f.assistantId }));
    expect(JSON.parse(row(f.assistantId).welcome_translations)).toEqual({});
  });

  it("keeps translations sent together with a new welcome message", async () => {
    const f = seed();
    signedIn = f.owner;
    await assistantRoute.PATCH(patch({ welcome_message: "Welcome!", welcome_translations: { hi: "स्वागत है!" } }), params({ id: f.assistantId }));
    expect(JSON.parse(row(f.assistantId).welcome_translations)).toEqual({ hi: "स्वागत है!" });
  });

  it("AI translation explains that it needs the gateway key", async () => {
    const f = seed();
    signedIn = f.owner;
    const res = await translateRoute.POST(new Request("http://test.local/x", { method: "POST" }), params({ id: f.assistantId }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain("AI_GATEWAY_API_KEY");
  });
});

describe("renaming the character", () => {
  it("updates the name in the welcome message and its translations", async () => {
    const f = seed();
    db().prepare("UPDATE assistants SET character_name = 'Leo', welcome_message = 'Hi, I''m Leo! 👋 How can I help?', welcome_translations = ? WHERE id = ?").run(
      JSON.stringify({ hi: "नमस्ते, मैं Leo हूँ!" }),
      f.assistantId,
    );
    signedIn = f.owner;
    // The settings form sends the unchanged welcome message along with the new name.
    await assistantRoute.PATCH(patch({ character_name: "Asha", welcome_message: "Hi, I'm Leo! 👋 How can I help?" }), params({ id: f.assistantId }));
    expect(row(f.assistantId).welcome_message).toBe("Hi, I'm Asha! 👋 How can I help?");
    expect(JSON.parse(row(f.assistantId).welcome_translations)).toEqual({ hi: "नमस्ते, मैं Asha हूँ!" });
  });

  it("only replaces the whole name, and leaves a welcome message being edited alone", async () => {
    const f = seed();
    db().prepare("UPDATE assistants SET character_name = 'Leo', welcome_message = 'Leo here — ask about Leonardo crowns!' WHERE id = ?").run(f.assistantId);
    signedIn = f.owner;
    await assistantRoute.PATCH(patch({ character_name: "Asha" }), params({ id: f.assistantId }));
    expect(row(f.assistantId).welcome_message).toBe("Asha here — ask about Leonardo crowns!");
    await assistantRoute.PATCH(patch({ character_name: "Mira", welcome_message: "Welcome to CareNest!" }), params({ id: f.assistantId }));
    expect(row(f.assistantId).welcome_message).toBe("Welcome to CareNest!");
  });
});
