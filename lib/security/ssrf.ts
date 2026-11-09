import { isIP } from "net";
import { lookup } from "dns/promises";

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

/**
 * Checks an IPv4 or IPv6 literal against private, loopback, link-local, and cloud
 * metadata ranges. Used both for a resolved hostname and for a URL that is itself an IP
 * literal, so a caller cannot bypass the allowlist below by submitting an IP directly.
 */
function isUnsafeAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) {
    const octets = address.split(".").map(Number);
    const [a, b] = octets;
    if (a === 127) return true; // loopback
    if (a === 10) return true; // private
    if (a === 172 && b >= 16 && b <= 31) return true; // private
    if (a === 192 && b === 168) return true; // private
    if (a === 169 && b === 254) return true; // link-local, includes 169.254.169.254 metadata
    if (a === 0) return true;
    return false;
  }
  if (kind === 6) {
    const normalized = address.toLowerCase();
    if (normalized === "::1") return true; // loopback
    if (normalized.startsWith("fe80:") || normalized.startsWith("fe8") || normalized.startsWith("fe9")) {
      return true; // link-local fe80::/10 (loose prefix match across fe80-febf)
    }
    if (/^fe[89ab][0-9a-f]:/.test(normalized)) return true; // fe80::/10, full range
    if (/^f[cd][0-9a-f]{2}:/.test(normalized)) return true; // unique local fc00::/7
    if (normalized.startsWith("::ffff:")) {
      // IPv4-mapped IPv6; check the embedded IPv4 address too.
      const mapped = normalized.replace("::ffff:", "");
      if (isIP(mapped) === 4) return isUnsafeAddress(mapped);
    }
    return false;
  }
  return false;
}

/**
 * Defense-in-depth guard for any admin-submitted URL that will drive a network fetch,
 * even indirectly (e.g. deriving an id to call a provider's own API with). Checks the
 * hostname against an explicit allowlist, then resolves it and rejects any A/AAAA record
 * landing in a private, loopback, link-local, or cloud-metadata range, so a DNS rebinding
 * attempt or an allowlisted-looking hostname that resolves internally is still caught.
 * This does not replace a domain allowlist for a specific adapter: callers should check
 * the hostname against their own allowed set first and pass only expected hosts here.
 */
export async function assertSafeUrl(rawUrl: string, allowedHosts: ReadonlySet<string>): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new UnsafeUrlError("Not a valid URL.");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new UnsafeUrlError(`Unsupported protocol "${url.protocol}".`);
  }

  const hostname = url.hostname.toLowerCase();
  if (!allowedHosts.has(hostname)) {
    throw new UnsafeUrlError(`Host "${hostname}" is not in the allowed list for this source.`);
  }

  if (isUnsafeAddress(hostname)) {
    throw new UnsafeUrlError(`Host "${hostname}" resolves to a disallowed address range.`);
  }

  try {
    const results = await lookup(hostname, { all: true, verbatim: true });
    for (const { address } of results) {
      if (isUnsafeAddress(address)) {
        throw new UnsafeUrlError(
          `Host "${hostname}" resolves to a private, loopback, link-local, or metadata address.`,
        );
      }
    }
  } catch (error) {
    if (error instanceof UnsafeUrlError) throw error;
    throw new UnsafeUrlError(`Could not resolve host "${hostname}".`);
  }

  return url;
}
