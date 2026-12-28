import dns from "dns/promises";
import https from "https";
import net from "net";

/**
 * Returns true if the given IPv4/IPv6 address belongs to a private, loopback,
 * link-local, multicast, or cloud metadata range (SSRF defense).
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();

  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true; // 0/8, 10/8, loopback
    if (a === 169 && b === 254) return true; // link-local & AWS/GCP metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
    if (a === 192 && b === 168) return true; // 192.168/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA fc00::/7
    if (
      normalized.startsWith("fe80:") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb")
    ) {
      return true; // link-local fe80::/10
    }
    if (normalized.startsWith("ff")) return true; // multicast
    const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateOrReservedIp(mapped[1]);
    return false;
  }

  return true;
}

interface ResolvedTarget {
  url: URL;
  address: string;
  family: 4 | 6;
}

/**
 * Validates an external HTTPS image URL and resolves its DNS ONCE, returning the
 * exact validated public IP to pin for the TCP connection (prevents DNS rebinding).
 */
export async function resolveSafeExternalImageUrl(
  rawUrl: string
): Promise<ResolvedTarget | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== "443") return null;

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return null;
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) return null;
    return {
      url: parsed,
      address: host,
      family: net.isIPv6(host) ? 6 : 4,
    };
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (records.length === 0) return null;
    if (records.some((rec) => isPrivateOrReservedIp(rec.address))) return null;
    const first = records[0];
    return {
      url: parsed,
      address: first.address,
      family: first.family === 6 ? 6 : 4,
    };
  } catch {
    return null;
  }
}

export async function isSafeExternalImageUrl(rawUrl: string): Promise<boolean> {
  return (await resolveSafeExternalImageUrl(rawUrl)) !== null;
}

/**
 * Fetches an external HTTPS PNG/JPEG image with:
 * - Single DNS resolution pinned into https.request lookup (DNS rebinding immune)
 * - Original hostname preserved for TLS SNI / certificate verification
 * - No redirects followed (3xx rejected)
 * - Strict content-type allowlist (image/png, image/jpeg)
 * - Streaming byte cap & timeout
 */
export async function fetchPinnedHttpsImage(
  rawUrl: string,
  options: { maxBytes?: number; timeoutMs?: number } = {}
): Promise<{ contentType: string; bytes: Uint8Array } | null> {
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 3000;

  const target = await resolveSafeExternalImageUrl(rawUrl);
  if (!target) return null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: { contentType: string; bytes: Uint8Array } | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const req = https.request(
      {
        protocol: "https:",
        hostname: target.url.hostname,
        port: 443,
        path: `${target.url.pathname}${target.url.search}`,
        method: "GET",
        servername: target.url.hostname,
        timeout: timeoutMs,
        headers: {
          Host: target.url.host,
          Accept: "image/png, image/jpeg",
          "User-Agent": "UniformOps-PDF-Renderer/1.0",
        },
        lookup: (_hostname, _opts, cb) => {
          cb(null, target.address, target.family);
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        // Reject redirects & non-200 responses strictly
        if (status !== 200) {
          res.resume();
          finish(null);
          return;
        }
        const contentType = String(res.headers["content-type"] || "").toLowerCase();
        if (!contentType.includes("image/png") && !contentType.includes("image/jpeg") && !contentType.includes("image/jpg")) {
          res.resume();
          finish(null);
          return;
        }

        const contentLen = Number(res.headers["content-length"] || 0);
        if (contentLen > maxBytes) {
          res.resume();
          finish(null);
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;

        res.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            req.destroy();
            finish(null);
            return;
          }
          chunks.push(chunk);
        });

        res.on("end", () => {
          if (total === 0) {
            finish(null);
            return;
          }
          finish({
            contentType,
            bytes: new Uint8Array(Buffer.concat(chunks)),
          });
        });

        res.on("error", () => finish(null));
      }
    );

    req.on("timeout", () => {
      req.destroy();
      finish(null);
    });
    req.on("error", () => finish(null));
    req.end();
  });
}
