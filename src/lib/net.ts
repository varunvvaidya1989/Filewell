import "server-only";
import dns from "node:dns";
import https from "node:https";
import net from "node:net";

/**
 * Outbound HTTP with SSRF protection (docs/design/agentic-assistant.md §6.4).
 *
 * - `fixedHostFetch`: for fixed, known APIs (Google). https only, host allowlist, no redirects, timeout, body cap.
 *   Uses global fetch, so tests can mock it.
 * - `guardedFetch`: for owner-supplied URLs (MCP, Phase 4). Same rules, plus DNS is resolved once inside the
 *   connection's own lookup and every address is checked, so a hostname can't point (or re-point) at a
 *   private, loopback or cloud-metadata address.
 */

export class NetError extends Error {
  constructor(
    public code: "blocked_url" | "blocked_address" | "redirect" | "too_large" | "timeout" | "network",
    message: string,
  ) {
    super(message);
    this.name = "NetError";
  }
}

export type NetResponse = { status: number; headers: Headers; text: string; json<T = unknown>(): T; /** Raw body (guardedFetch only). */ bytes?: Buffer; /** The URL that answered, after any redirects (guardedFetch only). */ url?: string };

function ipv4Blocked(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 // multicast, reserved, broadcast
  );
}

/** True for addresses an outbound request must never reach. */
export function isBlockedAddress(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return ipv4Blocked(ip);
  if (kind !== 6) return true;
  const x = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (x === "::" || x === "::1") return true;
  // IPv4-mapped / translated (::ffff:10.0.0.1, ::ffff:a00:1).
  const mapped = /^(?:0*:)*:?ffff:(?:0+:)?(.+)$/.exec(x);
  if (mapped) {
    const tail = mapped[1];
    if (net.isIP(tail) === 4) return ipv4Blocked(tail);
    const hex = tail.split(":");
    if (hex.length === 2) {
      const n = (parseInt(hex[0], 16) << 16) | parseInt(hex[1], 16);
      return ipv4Blocked([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join("."));
    }
    return true;
  }
  const first = parseInt(x.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local (includes Fly 6PN fdaa::/16)
    (first & 0xffc0) === 0xfe80 || // link-local
    (first & 0xff00) === 0xff00 || // multicast
    x.startsWith("64:ff9b:") || // NAT64
    x.startsWith("2001:db8:") // documentation
  );
}

function checkUrl(url: string, hosts?: string[]): URL {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new NetError("blocked_url", "Not a valid URL");
  }
  if (u.protocol !== "https:") throw new NetError("blocked_url", "Only https URLs are allowed");
  if (u.username || u.password) throw new NetError("blocked_url", "URLs with credentials are not allowed");
  if (hosts && !hosts.includes(u.hostname)) throw new NetError("blocked_url", `Host ${u.hostname} is not allowed`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && isBlockedAddress(host)) throw new NetError("blocked_address", "That address is not allowed");
  if (/^(localhost|.*\.localhost|.*\.internal|.*\.local)$/i.test(host)) throw new NetError("blocked_address", "That address is not allowed");
  return u;
}

type Opts = {
  timeoutMs?: number;
  maxBytes?: number;
  signal?: AbortSignal;
  /** guardedFetch only: follow up to this many redirects, checking every hop like the first URL. Default 0. */
  redirects?: number;
};

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new NetError("too_large", "Response too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function wrap(status: number, headers: Headers, text: string): NetResponse {
  return {
    status,
    headers,
    text,
    json<T>() {
      return JSON.parse(text) as T;
    },
  };
}

/** Requests to a fixed set of hosts (Google APIs). */
export async function fixedHostFetch(url: string, init: RequestInit, hosts: string[], opts: Opts = {}): Promise<NetResponse> {
  checkUrl(url, hosts);
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? 10_000);
  const signal = opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout;
  let res: Response;
  try {
    res = await fetch(url, { ...init, redirect: "manual", signal });
  } catch (e) {
    if (timeout.aborted) throw new NetError("timeout", "Request timed out");
    if (opts.signal?.aborted) throw e;
    throw new NetError("network", (e as Error).message || "Network error");
  }
  if (res.status >= 300 && res.status < 400) throw new NetError("redirect", "Redirects are not followed");
  const text = await readCapped(res, opts.maxBytes ?? 1_000_000);
  return wrap(res.status, res.headers, text);
}

/** The lookup used by guardedFetch's connection: resolves once and refuses any blocked address. */
export function guardedLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void,
) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as dns.LookupAddress[];
    if (!list.length || list.some((a) => isBlockedAddress(a.address))) return callback(new NetError("blocked_address", "That address is not allowed") as NodeJS.ErrnoException, "", 0);
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

/** Requests to owner-supplied URLs (MCP servers, OAuth discovery). */
export async function guardedFetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}, opts: Opts = {}): Promise<NetResponse> {
  const u = checkUrl(url);
  const maxBytes = opts.maxBytes ?? 1_000_000;
  return new Promise((resolve, reject) => {
    const req = https.request(
      u,
      { method: init.method || "GET", headers: init.headers, lookup: guardedLookup as never, timeout: opts.timeoutMs ?? 10_000, signal: opts.signal },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400) {
          res.resume();
          const location = res.headers.location;
          if (!opts.redirects || !location) return reject(new NetError("redirect", "Redirects are not followed"));
          let next: string;
          try {
            next = new URL(location, u).toString();
          } catch {
            return reject(new NetError("redirect", "Bad redirect"));
          }
          // Each hop goes through checkUrl and the guarded DNS lookup again.
          return guardedFetch(next, status === 303 ? { headers: init.headers } : init, { ...opts, redirects: opts.redirects - 1 }).then(resolve, reject);
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            req.destroy(new NetError("too_large", "Response too large"));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          const headers = new Headers();
          for (const [k, v] of Object.entries(res.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(", ") : String(v));
          const body = Buffer.concat(chunks);
          resolve({ ...wrap(status, headers, body.toString("utf8")), bytes: body, url: u.toString() });
        });
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new NetError("timeout", "Request timed out")));
    req.on("error", (e) => reject(e instanceof NetError ? e : new NetError("network", e.message)));
    if (init.body) req.write(init.body);
    req.end();
  });
}
