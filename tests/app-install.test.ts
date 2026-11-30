import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { seed } from "./helpers";

const manifestRoute = await import("@/app/widget/[key]/manifest.webmanifest/route");
const iconRoute = await import("@/app/widget/[key]/app-icon/[size]/route");
const swRoute = await import("@/app/widget/[key]/sw.js/route");
const qrRoute = await import("@/app/widget/[key]/qr/route");

const keyOf = (id: string) => (db().prepare("SELECT public_key FROM assistants WHERE id = ?").get(id) as { public_key: string }).public_key;
const req = (path = "/x") => new Request(`http://test.local${path}`);
const PNG = [0x89, 0x50, 0x4e, 0x47];

function setup(over: Record<string, string | number> = {}) {
  const f = seed();
  const sets = { brand_name: "CareNest Dental", character_name: "Asha", brand_color: "#0f766e", ...over };
  for (const [k, v] of Object.entries(sets)) db().prepare(`UPDATE assistants SET ${k} = ? WHERE id = ?`).run(v, f.assistantId);
  return { ...f, key: keyOf(f.assistantId) };
}

describe("manifest", () => {
  it("meets the install requirements and is scoped to the assistant's link", async () => {
    const f = setup();
    const res = await manifestRoute.GET(req(), { params: Promise.resolve({ key: f.key }) });
    expect(res.headers.get("content-type")).toContain("application/manifest+json");
    const m = await res.json();
    expect(m).toMatchObject({
      name: "Asha · CareNest Dental",
      short_name: "Asha",
      display: "standalone",
      scope: `/widget/${f.key}`,
      start_url: `/widget/${f.key}?app=1`,
      theme_color: "#0f766e",
    });
    // Chrome needs 192px and 512px icons; Android uses maskable ones for adaptive shapes.
    const sizes = m.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}/${i.purpose}`);
    expect(sizes).toEqual(expect.arrayContaining(["192x192/any", "512x512/any", "192x192/maskable", "512x512/maskable"]));
    for (const i of m.icons) expect(i.src.startsWith(`/widget/${f.key}/app-icon/`)).toBe(true);
  });

  it("uses the brand as the short name when the character name is too long", async () => {
    const f = setup({ character_name: "Professor Lakshminarayanan", brand_name: "Brewline" });
    const m = await (await manifestRoute.GET(req(), { params: Promise.resolve({ key: f.key }) })).json();
    expect(m.short_name).toBe("Brewline");
  });

  it("is unavailable when the widget is switched off or the key is unknown", async () => {
    const f = setup({ widget_enabled: 0 });
    expect((await manifestRoute.GET(req(), { params: Promise.resolve({ key: f.key }) })).status).toBe(404);
    expect((await manifestRoute.GET(req(), { params: Promise.resolve({ key: "pk_nope" }) })).status).toBe(404);
  });

  it("includes the fixed widget language", async () => {
    const f = setup({ widget_language: "hi" });
    expect((await (await manifestRoute.GET(req(), { params: Promise.resolve({ key: f.key }) })).json()).lang).toBe("hi");
  });
});

// The first render loads the image engine (a few seconds, once per process).
describe("icons", { timeout: 30_000 }, () => {
  for (const size of [180, 192, 512])
    it(`renders a ${size}px PNG`, async () => {
      const f = setup();
      const res = await iconRoute.GET(req(), { params: Promise.resolve({ key: f.key, size: String(size) }) });
      expect(res.headers.get("content-type")).toBe("image/png");
      const buf = new Uint8Array(await res.arrayBuffer());
      expect([...buf.slice(0, 4)]).toEqual(PNG);
      // PNG width and height are big-endian at bytes 16-23.
      const view = new DataView(buf.buffer);
      expect([view.getUint32(16), view.getUint32(20)]).toEqual([size, size]);
    });

  it("rejects other sizes", async () => {
    const f = setup();
    expect((await iconRoute.GET(req(), { params: Promise.resolve({ key: f.key, size: "64" }) })).status).toBe(404);
  });
});

describe("service worker", () => {
  it("is allowed to control the app link and carries offline text in every language", async () => {
    const f = setup();
    const res = await swRoute.GET(req(), { params: Promise.resolve({ key: f.key }) });
    expect(res.headers.get("content-type")).toContain("javascript");
    expect(res.headers.get("service-worker-allowed")).toBe(`/widget/${f.key}`);
    const js = await res.text();
    expect(js).toContain("You're offline.");
    expect(js).toContain("आप ऑफ़लाइन हैं।");
    expect(js).toContain('event.request.mode !== "navigate"'); // never caches chats or API calls
    expect(() => new Function(js)).not.toThrow(); // valid JavaScript
  });
});

describe("QR code", () => {
  it("points at the app link, as PNG or SVG, and can be downloaded", async () => {
    const f = setup();
    const png = await qrRoute.GET(req(`/widget/${f.key}/qr?format=png&download=1`), { params: Promise.resolve({ key: f.key }) });
    expect(png.headers.get("content-type")).toBe("image/png");
    expect(png.headers.get("content-disposition")).toBe('attachment; filename="carenest-dental-qr.png"');
    expect([...new Uint8Array(await png.arrayBuffer()).slice(0, 4)]).toEqual(PNG);
    const svg = await qrRoute.GET(req(`/widget/${f.key}/qr?format=svg`), { params: Promise.resolve({ key: f.key }) });
    expect(svg.headers.get("content-type")).toBe("image/svg+xml");
    expect(svg.headers.get("content-disposition")).toBeNull();
    expect(await svg.text()).toContain("<svg");
  });

  it("is unavailable when the widget is off", async () => {
    const f = setup({ widget_enabled: 0 });
    expect((await qrRoute.GET(req(), { params: Promise.resolve({ key: f.key }) })).status).toBe(404);
  });
});
