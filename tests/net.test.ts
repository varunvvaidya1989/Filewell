import dns from "node:dns";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixedHostFetch, guardedFetch, guardedLookup, isBlockedAddress } from "@/lib/net";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fdaa::1",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:a9fe:a9fe",
    "not-an-ip",
  ])("blocks %s", (ip) => expect(isBlockedAddress(ip)).toBe(true));

  it.each(["8.8.8.8", "142.250.183.14", "172.32.0.1", "100.128.0.1", "2607:f8b0:4004:c07::64", "::ffff:8.8.8.8"])("allows %s", (ip) => expect(isBlockedAddress(ip)).toBe(false));
});

describe("fixedHostFetch", () => {
  const hosts = ["www.googleapis.com"];
  const ok = () => vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));

  it("allows https to a listed host", async () => {
    ok();
    expect((await fixedHostFetch("https://www.googleapis.com/x", {}, hosts)).status).toBe(200);
  });

  it.each([
    ["http://www.googleapis.com/x", "blocked_url"],
    ["https://evil.example.com/x", "blocked_url"],
    ["https://user:pw@www.googleapis.com/x", "blocked_url"],
    ["not a url", "blocked_url"],
  ])("refuses %s", async (url, code) => {
    ok();
    await expect(fixedHostFetch(url, {}, hosts)).rejects.toMatchObject({ code });
  });

  it("doesn't follow redirects", async () => {
    const seen: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      seen.push(init);
      return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } });
    });
    await expect(fixedHostFetch("https://www.googleapis.com/x", {}, hosts)).rejects.toMatchObject({ code: "redirect" });
    expect(seen[0].redirect).toBe("manual");
  });

  it("caps the response size", async () => {
    vi.stubGlobal("fetch", async () => new Response("x".repeat(5000), { status: 200 }));
    await expect(fixedHostFetch("https://www.googleapis.com/x", {}, hosts, { maxBytes: 1000 })).rejects.toMatchObject({ code: "too_large" });
  });

  it("times out", async () => {
    vi.stubGlobal("fetch", (_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))));
    await expect(fixedHostFetch("https://www.googleapis.com/x", {}, hosts, { timeoutMs: 20 })).rejects.toMatchObject({ code: "timeout" });
  });
});

describe("guardedFetch", () => {
  it.each([
    ["http://example.com/", "blocked_url"],
    ["https://169.254.169.254/latest/meta-data", "blocked_address"],
    ["https://[::1]/", "blocked_address"],
    ["https://10.0.0.5/", "blocked_address"],
    ["https://localhost/", "blocked_address"],
    ["https://db.internal/", "blocked_address"],
  ])("refuses %s before connecting", async (url, code) => {
    await expect(guardedFetch(url)).rejects.toMatchObject({ code });
  });

  it("refuses a hostname that resolves to a private address (checked in the connection's own lookup)", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(((_h: string, _o: unknown, cb: (e: null, a: dns.LookupAddress[]) => void) =>
      cb(null, [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.7", family: 4 }])) as never);
    const err = await new Promise<Error | null>((resolve) => guardedLookup("rebind.example", {}, (e) => resolve(e)));
    expect(err).toMatchObject({ code: "blocked_address" });
  });

  it("passes a hostname that resolves only to public addresses", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(((_h: string, _o: unknown, cb: (e: null, a: dns.LookupAddress[]) => void) => cb(null, [{ address: "93.184.216.34", family: 4 }])) as never);
    const res = await new Promise<{ e: Error | null; a: unknown }>((resolve) => guardedLookup("ok.example", {}, (e, a) => resolve({ e, a })));
    expect(res).toEqual({ e: null, a: "93.184.216.34" });
  });
});
