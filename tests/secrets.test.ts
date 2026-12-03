import { afterEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { decrypt, encrypt, needsReencrypt } from "@/lib/secrets";

const key = () => crypto.randomBytes(32).toString("base64");

afterEach(() => {
  delete process.env.ENCRYPTION_KEYS;
  delete process.env.ENCRYPTION_KEY_ID;
});

describe("secrets", () => {
  it("v1 still works without a keyring", () => {
    const t = encrypt("token-123");
    expect(t.startsWith("v1.")).toBe(true);
    expect(decrypt(t)).toBe("token-123");
    expect(needsReencrypt(t)).toBe(false);
  });

  it("v2 uses the keyring, reads old v1 values, and marks them for re-encryption", () => {
    const old = encrypt("legacy");
    process.env.ENCRYPTION_KEYS = JSON.stringify({ k1: key() });
    const t = encrypt("token-123");
    expect(t.startsWith("v2.k1.")).toBe(true);
    expect(decrypt(t)).toBe("token-123");
    expect(decrypt(old)).toBe("legacy");
    expect(needsReencrypt(old)).toBe(true);
    expect(needsReencrypt(t)).toBe(false);
  });

  it("rotating keys keeps old values readable", () => {
    const k1 = key();
    process.env.ENCRYPTION_KEYS = JSON.stringify({ k1 });
    const t = encrypt("before rotation");
    process.env.ENCRYPTION_KEYS = JSON.stringify({ k1, k2: key() });
    expect(decrypt(t)).toBe("before rotation");
    expect(encrypt("after").startsWith("v2.k2.")).toBe(true);
    expect(needsReencrypt(t)).toBe(true);
  });

  it("a value bound to one row can't be read as another's", () => {
    process.env.ENCRYPTION_KEYS = JSON.stringify({ k1: key() });
    const t = encrypt("refresh-token", "connections:con_1:ast_a");
    expect(decrypt(t, "connections:con_1:ast_a")).toBe("refresh-token");
    expect(decrypt(t, "connections:con_1:ast_b")).toBeNull();
  });

  it("rejects a malformed keyring", () => {
    process.env.ENCRYPTION_KEYS = JSON.stringify({ k1: "short" });
    expect(() => encrypt("x")).toThrow(/32 bytes/);
  });
});
