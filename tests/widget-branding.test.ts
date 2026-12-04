import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, type Assistant, type User } from "@/lib/db";
import { seed } from "./helpers";

// ---- Fakes: the signed-in user, and the websites the importer reads. ----
let signedIn: User | null = null;
vi.mock("@/lib/auth", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/auth")>()), currentUser: async () => signedIn }));

type Page = { status?: number; body: string | Buffer; url?: string };
const site = new Map<string, Page>();
const fetched: string[] = [];
vi.mock("@/lib/net", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/net")>();
  return {
    ...actual,
    guardedFetch: async (url: string) => {
      fetched.push(url);
      const p = site.get(url);
      if (!p) throw new actual.NetError("network", "unreachable");
      const bytes = Buffer.isBuffer(p.body) ? p.body : Buffer.from(p.body);
      return { status: p.status ?? 200, headers: new Headers(), text: bytes.toString("utf8"), bytes, url: p.url ?? url, json: () => JSON.parse(bytes.toString()) };
    },
  };
});

const { pickColors, pickFont, logoCandidates, pickName, importBrand, normalizeSiteUrl } = await import("@/lib/brand-import");
const { checkLogo, logoFromDataUri, sniffImage, LOGO_MAX_BYTES } = await import("@/lib/brand-logo");
const { parseTheme, headerColors, DEFAULT_THEME, textOnAll } = await import("@/lib/widget-theme");
const { contrastRatio } = await import("@/lib/color");
const assistantRoute = await import("@/app/api/assistants/[id]/route");
const importRoute = await import("@/app/api/assistants/[id]/branding/import/route");
const logoRoute = await import("@/app/api/widget/[key]/logo/route");

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#e11d48"/></svg>');
const dataUri = (type: string, b: Buffer) => `data:${type};base64,${b.toString("base64")}`;
const req = (method: string, body?: unknown) =>
  new Request("http://test.local/x", { method, headers: { "content-type": "application/json", "x-forwarded-for": `10.2.0.${Math.floor(Math.random() * 250)}` }, body: body === undefined ? undefined : JSON.stringify(body) });
const assistant = (id: string) => db().prepare("SELECT * FROM assistants WHERE id = ?").get(id) as Assistant;

beforeEach(() => {
  site.clear();
  fetched.length = 0;
  signedIn = null;
});

describe("reading a website's brand", () => {
  it("prefers the declared theme colour and brand variables over incidental colours", () => {
    const html = `<meta name="theme-color" content="#0F766E"><style>.footer a{color:#ff0000} .x{color:#ff0000}</style>`;
    expect(pickColors(html, "").color).toBe("#0f766e");
    const css = `:root{--brand-primary:#7c3aed;--primary-light:#ede9fe} p{color:#333} .tag{color:#ef4444}`;
    expect(pickColors("", css).color).toBe("#7c3aed");
  });

  it("ignores greys, white and black, and finds a distinct accent", () => {
    const css = `body{color:#111;background:#fff} .card{border-color:#e5e7eb} .btn-primary{background-color:#2563eb} :root{--accent:#f59e0b} a:hover{color:rgb(37, 99, 235)}`;
    expect(pickColors("", css)).toEqual({ color: "#2563eb", accent: "#f59e0b" });
    expect(pickColors("", "body{color:#000;background:#fafafa}")).toEqual({ color: null, accent: null });
  });

  it("reads rgb() and hsl() colours, and skips mostly transparent ones", () => {
    expect(pickColors("", ".btn{background:rgb(220, 38, 38)}").color).toBe("#dc2626");
    expect(pickColors("", ".btn{background:hsl(0, 100%, 50%)}").color).toBe("#ff0000");
    expect(pickColors("", ".btn{background:hsl(240deg 100% 25%)}").color).toBe("#000080");
    expect(pickColors("", ".btn{background:rgba(220, 38, 38, .1)}").color).toBeNull();
  });

  it("maps the site's font to the closest style", () => {
    expect(pickFont("", "body{font-family:'Playfair Display',serif}")).toEqual({ font: "classic", name: "Playfair Display" });
    expect(pickFont('<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600" rel="stylesheet">', "")).toMatchObject({ font: "geometric", name: "Poppins" });
    expect(pickFont("", "html{font-family:Nunito,sans-serif}").font).toBe("rounded");
    expect(pickFont("", "body{font-family:-apple-system,BlinkMacSystemFont}").font).toBe("modern");
  });

  it("orders logo candidates: declared logo, header logo image, big icons, favicon", () => {
    const html = `
      <link rel="icon" href="/favicon-32.png" sizes="32x32"><link rel="apple-touch-icon" href="/apple.png" sizes="180x180">
      <script type="application/ld+json">{"@type":"Organization","logo":{"@type":"ImageObject","url":"https://cdn.acme.in/logo-ld.png"}}</script>
      <header><a href="/"><img class="site-logo" src="/img/acme-logo.svg" alt="Acme"></a></header>
      <footer><img src="/partners/visa-logo.png" class="payment-logo"></footer>
      <img src="http://insecure.test/logo.png">`;
    expect(logoCandidates(html, "https://acme.in/")).toEqual([
      "https://cdn.acme.in/logo-ld.png",
      "https://acme.in/img/acme-logo.svg",
      "https://acme.in/apple.png",
      "https://acme.in/favicon-32.png",
      "https://acme.in/favicon.ico",
    ]);
  });

  it("reads a logo drawn inline in the header, but not icon sprites", () => {
    const html = `<header><a href="/" class="site-header__logo"><svg viewBox="0 0 80 20"><path d="M0 0h80v20H0z"/></svg></a><button><svg class="icon"><use href="#cart"/></svg></button></header>`;
    const [first, ...rest] = logoCandidates(html, "https://acme.in/");
    expect(first.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const svg = Buffer.from(first.split(",")[1], "base64").toString();
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox/);
    expect(checkLogo(Buffer.from(svg))).toBe("image/svg+xml");
    expect(rest).toEqual(["https://acme.in/favicon.ico"]);
  });

  it("doesn't treat pale tints or CSS keywords as brand colours and fonts", () => {
    expect(pickColors("", ":root{--accent:#ece9e2} .btn{background:#136f99}").accent).toBeNull();
    expect(pickFont("", "body{font-family:initial} :root{--font-body:'DM Sans',sans-serif}")).toEqual({ font: "geometric", name: "DM Sans" });
  });

  it("prefers a proper logo over a tiny favicon, but uses the favicon if that's all there is", async () => {
    const png = (w: number) => {
      const b = Buffer.alloc(40);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
      b.writeUInt32BE(w, 16);
      b.writeUInt32BE(w, 20);
      return b;
    };
    site.set("https://a.example/", { body: '<link rel="icon" href="/fav.png" sizes="32x32"><link rel="apple-touch-icon" href="/touch.png">' });
    site.set("https://a.example/fav.png", { body: png(32) });
    site.set("https://a.example/touch.png", { body: png(180) });
    expect((await importBrand("a.example")).logo).toBe(dataUri("image/png", png(180)));
    site.set("https://b.example/", { body: '<link rel="icon" href="/fav.png">' });
    site.set("https://b.example/fav.png", { body: png(32) });
    expect((await importBrand("b.example")).logo).toBe(dataUri("image/png", png(32)));
  });

  it("finds the business name", () => {
    expect(pickName('<meta property="og:site_name" content="Acme Dental &amp; Co">', "acme.in")).toBe("Acme Dental & Co");
    expect(pickName("<title>Home | Acme Dental</title>", "acme.in")).toBe("Acme Dental");
    expect(pickName("<title>Sharma Sweets - Best mithai in Pune</title>", "x.in")).toBe("Sharma Sweets");
    expect(pickName("<title>Acme Dental | Pune</title>", "acme.in")).toBe("Acme Dental");
    expect(pickName("", "www.shopkart.in")).toBe("Shopkart");
  });

  it("only uses https addresses", () => {
    expect(normalizeSiteUrl("acme.in")).toBe("https://acme.in/");
    expect(normalizeSiteUrl("http://acme.in/about")).toBe("https://acme.in/about");
    expect(() => normalizeSiteUrl("  ")).toThrow();
  });

  it("imports from a live site: follows to the final page, reads its stylesheet, and skips logos that aren't images", async () => {
    site.set("https://acme.in/", {
      url: "https://www.acme.in/",
      body: `<title>Acme Dental | Pune</title><link rel="stylesheet" href="/site.css"><header><img class="logo" src="/broken-logo.png"></header><link rel="icon" href="/icon.svg" type="image/svg+xml">`,
    });
    site.set("https://www.acme.in/site.css", { body: ":root{--primary:#0e7490;--accent:#f97316} body{font-family:Merriweather,serif}" });
    site.set("https://www.acme.in/broken-logo.png", { body: "<html>Not found</html>" });
    site.set("https://www.acme.in/icon.svg", { body: SVG });
    const s = await importBrand("acme.in");
    expect(s).toMatchObject({ url: "https://www.acme.in/", name: "Acme Dental", color: "#0e7490", accent: "#f97316", font: "classic", header: "light" });
    expect(s.logo).toBe(dataUri("image/svg+xml", SVG));
  });

  it("explains when the site can't be read", async () => {
    await expect(importBrand("nowhere.example")).rejects.toThrow(/Couldn't open nowhere\.example/);
    site.set("https://down.example/", { status: 503, body: "" });
    await expect(importBrand("down.example")).rejects.toThrow(/HTTP 503/);
  });
});

describe("logos", () => {
  it("are checked by their bytes", () => {
    expect(sniffImage(PNG)).toBe("image/png");
    expect(checkLogo(SVG)).toBe("image/svg+xml");
    expect(logoFromDataUri(dataUri("image/jpeg", PNG)).type).toBe("image/png"); // claimed type doesn't matter
    expect(() => checkLogo(Buffer.from("hello"))).toThrow(/supported image/);
    expect(() => checkLogo(Buffer.concat([PNG, Buffer.alloc(LOGO_MAX_BYTES)]))).toThrow(/too large/);
    expect(() => logoFromDataUri("https://example.com/logo.png")).toThrow();
  });

  it("refuse SVGs that could run code or load content", () => {
    for (const bad of [
      '<svg><script>alert(1)</script></svg>',
      '<svg onload="alert(1)"></svg>',
      '<svg><foreignObject><iframe src="x"/></foreignObject></svg>',
      '<svg><a href="javascript:alert(1)">x</a></svg>',
      '<svg><use href="https://evil.test/x.svg#a"/></svg>',
    ])
      expect(() => checkLogo(Buffer.from(bad))).toThrow(/scripts or external content/);
  });
});

describe("theme", () => {
  it("keeps valid stored fields and defaults the rest", () => {
    expect(parseTheme("not json")).toEqual(DEFAULT_THEME);
    expect(parseTheme(JSON.stringify({ header: "light", font: "comic-sans", accent: "red", splash: false }))).toEqual({ ...DEFAULT_THEME, header: "light", splash: false });
  });

  it("keeps header text readable on gradients, falling back to solid when the accent can't carry it", () => {
    const h = headerColors({ header: "gradient", accent: "#0ea5a4" }, "#136f99");
    expect(h.background).toContain("linear-gradient");
    expect(h.color).toBe("#ffffff");
    expect(contrastRatio("#136f99", h.color)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#0ea5a4", h.color)).toBeGreaterThanOrEqual(3);
    // Navy into pale yellow: white text would vanish on the yellow end, so the header stays solid navy.
    expect(headerColors({ header: "gradient", accent: "#fde047" }, "#1e3a8a")).toEqual({ background: "#1e3a8a", color: "#ffffff", light: false });
    expect(headerColors({ header: "light", accent: "" }, "#1e3a8a")).toMatchObject({ background: "#ffffff", light: true });
    expect(textOnAll("#fde047")).toBe("#0f172a");
  });
});

describe("saving the look", () => {
  it("saves the theme and logo, serves the logo, and removes it", async () => {
    const { owner, assistantId } = seed();
    signedIn = owner;
    const res = await assistantRoute.PATCH(req("PATCH", { widget_theme: { header: "gradient", accent: "#f97316", font: "rounded", corners: "sharp", splash: true, source: "https://acme.in/", logo: "ffffffff" }, brand_logo: dataUri("image/png", PNG) }), {
      params: Promise.resolve({ id: assistantId }),
    });
    expect(res.status).toBe(200);
    const theme = parseTheme(assistant(assistantId).widget_theme);
    expect(theme).toMatchObject({ header: "gradient", accent: "#f97316", font: "rounded", corners: "sharp", source: "https://acme.in/" });
    expect(theme.logo).toMatch(/^[a-f0-9]{16}$/);
    expect(theme.logo).not.toBe("ffffffff"); // the client can't set the hash

    const key = assistant(assistantId).public_key;
    const served = await logoRoute.GET(new Request(`http://test.local/api/widget/${key}/logo?v=${theme.logo}`), { params: Promise.resolve({ key }) });
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(served.headers.get("content-security-policy")).toContain("sandbox");
    expect(served.headers.get("cache-control")).toContain("immutable");
    expect(Buffer.from(await served.arrayBuffer()).equals(PNG)).toBe(true);

    // Changing only the theme keeps the logo.
    await assistantRoute.PATCH(req("PATCH", { widget_theme: { header: "light" } }), { params: Promise.resolve({ id: assistantId }) });
    expect(parseTheme(assistant(assistantId).widget_theme)).toMatchObject({ header: "light", logo: theme.logo, corners: "sharp" });

    await assistantRoute.PATCH(req("PATCH", { brand_logo: "" }), { params: Promise.resolve({ id: assistantId }) });
    expect(parseTheme(assistant(assistantId).widget_theme).logo).toBe("");
    const gone = await logoRoute.GET(new Request(`http://test.local/api/widget/${key}/logo`), { params: Promise.resolve({ key }) });
    expect(gone.status).toBe(404);
  });

  it("rejects bad logos and themes with a clear message", async () => {
    const { owner, assistantId } = seed();
    signedIn = owner;
    const bad = await assistantRoute.PATCH(req("PATCH", { brand_logo: dataUri("image/svg+xml", Buffer.from("<svg><script>x</script></svg>")) }), { params: Promise.resolve({ id: assistantId }) });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/scripts/);
    const badTheme = await assistantRoute.PATCH(req("PATCH", { widget_theme: { header: "neon" } }), { params: Promise.resolve({ id: assistantId }) });
    expect(badTheme.status).toBe(400);
    expect(parseTheme(assistant(assistantId).widget_theme)).toEqual(DEFAULT_THEME);
  });

  it("only lets people who manage the assistant run an import", async () => {
    const { assistantId } = seed();
    const other = seed().owner;
    signedIn = other;
    const r = await importRoute.POST(req("POST", { url: "acme.in" }), { params: Promise.resolve({ id: assistantId }) });
    expect(r.status).toBe(404);
    expect(fetched).toEqual([]);
  });

  it("returns the suggestion without saving anything", async () => {
    const { owner, assistantId } = seed();
    signedIn = owner;
    site.set("https://shop.example/", { body: '<meta name="theme-color" content="#be123c"><title>Rose Bakery</title>' });
    const before = assistant(assistantId);
    const r = await importRoute.POST(req("POST", { url: "shop.example" }), { params: Promise.resolve({ id: assistantId }) });
    expect(r.status).toBe(200);
    expect((await r.json()).suggestion).toMatchObject({ name: "Rose Bakery", color: "#be123c", logo: null, header: "solid" });
    expect(assistant(assistantId)).toEqual(before);
  });
});
