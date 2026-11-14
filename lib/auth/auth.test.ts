import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));

import { DUMMY_HASH, hashPassword, verifyPassword } from "./password";
import { decodeSession, encodeSession } from "./session";
import { normalizeEmail, validateLogin, validateSignup } from "./validation";

describe("password hashing", () => {
  it("verifies the right password and rejects the wrong one", async () => {
    const stored = await hashPassword("correct horse battery");
    expect(stored.startsWith("scrypt$")).toBe(true);
    expect(stored).not.toContain("correct horse");
    expect(await verifyPassword("correct horse battery", stored)).toBe(true);
    expect(await verifyPassword("wrong password", stored)).toBe(false);
  });

  it("salts each hash, and never accepts the dummy hash", async () => {
    expect(await hashPassword("same password")).not.toBe(await hashPassword("same password"));
    expect(await verifyPassword("anything", DUMMY_HASH)).toBe(false);
    expect(await verifyPassword("anything", "not-a-hash")).toBe(false);
  });
});

describe("session cookie", () => {
  const session = { userId: "user_1", name: "Sam" };

  it("round-trips a signed session", () => {
    expect(decodeSession(encodeSession(session))).toEqual(session);
  });

  it("rejects a tampered, malformed or expired token", () => {
    const token = encodeSession(session);
    const [payload, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "user_2", n: "Sam", e: Date.now() + 100000 })).toString("base64url");
    expect(decodeSession(`${forged}.${signature}`)).toBeNull();
    expect(decodeSession(`${payload}.bad`)).toBeNull();
    expect(decodeSession("garbage")).toBeNull();
    expect(decodeSession(undefined)).toBeNull();
    expect(decodeSession(token, Date.now() + 31 * 24 * 60 * 60 * 1000)).toBeNull();
  });
});

describe("sign up and sign in validation", () => {
  it("normalizes emails", () => {
    expect(normalizeEmail("  Sam@Example.COM ")).toBe("sam@example.com");
    expect(normalizeEmail("not an email")).toBeNull();
    expect(normalizeEmail(42)).toBeNull();
  });

  it("accepts a good sign up and rejects each bad field", () => {
    expect(validateSignup({ email: "a@b.co", password: "longenough1", displayName: "Sam P" })).toMatchObject({ ok: true });
    expect(validateSignup({ email: "x", password: "longenough1", displayName: "Sam" })).toMatchObject({ ok: false, field: "email" });
    expect(validateSignup({ email: "a@b.co", password: "short", displayName: "Sam" })).toMatchObject({ ok: false, field: "password" });
    expect(validateSignup({ email: "a@b.co", password: "longenough1", displayName: "S" })).toMatchObject({ ok: false, field: "displayName" });
    expect(validateSignup({ email: "a@b.co", password: "longenough1", displayName: "see http://spam.example" })).toMatchObject({ ok: false, field: "displayName" });
  });

  it("requires an email and password to sign in", () => {
    expect(validateLogin({ email: "A@B.co", password: "x" })).toEqual({ email: "a@b.co", password: "x" });
    expect(validateLogin({ email: "a@b.co", password: "" })).toBeNull();
    expect(validateLogin(null)).toBeNull();
  });
});
