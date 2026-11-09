import { describe, expect, it, vi } from "vitest";

// Mocked so this test never makes a real DNS query and can deterministically exercise
// every address range the guard is supposed to catch, including rebinding-style cases
// where an allowed hostname resolves to a private or metadata address.
vi.mock("dns/promises", () => ({
  lookup: vi.fn(),
}));

import { lookup } from "dns/promises";
import { assertSafeUrl, UnsafeUrlError } from "./ssrf";

const mockLookup = lookup as unknown as ReturnType<typeof vi.fn>;

describe("assertSafeUrl", () => {
  it("rejects a host not in the allowlist, before any DNS lookup", async () => {
    await expect(assertSafeUrl("https://evil.example.com/x", new Set(["reddit.com"]))).rejects.toThrow(
      UnsafeUrlError,
    );
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it("rejects a lookalike host not literally in the allowlist", async () => {
    await expect(
      assertSafeUrl("https://reddit.com.evil.com/x", new Set(["reddit.com"])),
    ).rejects.toThrow(UnsafeUrlError);
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it("rejects an allowlisted hostname that resolves to a private address (rebinding-style)", async () => {
    mockLookup.mockResolvedValueOnce([{ address: "10.0.0.5", family: 4 }]);
    await expect(assertSafeUrl("https://reddit.com/x", new Set(["reddit.com"]))).rejects.toThrow(
      UnsafeUrlError,
    );
  });

  it("rejects a hostname resolving to the cloud metadata address", async () => {
    mockLookup.mockResolvedValueOnce([{ address: "169.254.169.254", family: 4 }]);
    await expect(assertSafeUrl("https://reddit.com/x", new Set(["reddit.com"]))).rejects.toThrow(
      UnsafeUrlError,
    );
  });

  it("rejects a hostname resolving to IPv6 loopback", async () => {
    mockLookup.mockResolvedValueOnce([{ address: "::1", family: 6 }]);
    await expect(assertSafeUrl("https://reddit.com/x", new Set(["reddit.com"]))).rejects.toThrow(
      UnsafeUrlError,
    );
  });

  it("rejects a bare private IPv4 address used directly as the host", async () => {
    await expect(
      assertSafeUrl("https://127.0.0.1/x", new Set(["127.0.0.1"])),
    ).rejects.toThrow(UnsafeUrlError);
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it("rejects an unsupported protocol", async () => {
    await expect(assertSafeUrl("file:///etc/passwd", new Set(["reddit.com"]))).rejects.toThrow(
      UnsafeUrlError,
    );
  });

  it("allows an allowlisted hostname that resolves to a public address", async () => {
    mockLookup.mockResolvedValueOnce([{ address: "151.101.1.140", family: 4 }]);
    const url = await assertSafeUrl("https://reddit.com/r/headphones/comments/abc123/x", new Set(["reddit.com"]));
    expect(url.hostname).toBe("reddit.com");
  });
});
