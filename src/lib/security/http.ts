import crypto from "crypto";
import { NextResponse } from "next/server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidUuid(value: string | null | undefined): boolean {
  return Boolean(value && UUID_REGEX.test(value));
}

export function isValidIsoDate(value: string | null | undefined): boolean {
  if (!value || !ISO_DATE_REGEX.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime());
}

/**
 * Constant-time secret comparison using SHA-256 digests so length differences
 * never leak timing information.
 */
export function timingSafeEqualSecret(provided: string, expected: string): boolean {
  const a = crypto.createHash("sha256").update(provided, "utf8").digest();
  const b = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Prevents open redirects after login. Only permits internal paths inside the
 * expected role prefix (e.g., "/admin" or "/agent").
 */
export function safeRedirectPath(
  next: string | null | undefined,
  role: "admin" | "agent"
): string {
  const fallback = role === "admin" ? "/admin" : "/agent";
  if (!next || typeof next !== "string") return fallback;
  const trimmed = next.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  if (trimmed === fallback || trimmed.startsWith(`${fallback}/`) || trimmed.startsWith(`${fallback}?`)) {
    return trimmed;
  }
  return fallback;
}

/**
 * Returns a trusted app origin for QR verification links inside generated PDFs
 * and emails, preventing Origin-header poisoning attacks.
 */
export function getSafeAppOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through
    }
  }
  const reqUrl = new URL(request.url);
  return reqUrl.origin;
}

/**
 * Same-origin CSRF check for state-changing API routes (POST, PATCH, DELETE).
 * Rejects cross-site browser requests when Origin or Sec-Fetch-Site indicates
 * another origin.
 */
export function verifySameOrigin(request: Request): NextResponse | null {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite.toLowerCase() === "cross-site") {
    return NextResponse.json(
      { error: "Cross-site requests are not permitted." },
      { status: 403 }
    );
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    // Non-browser API clients or same-origin requests without Origin header
    return null;
  }

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = (
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      new URL(request.url).host
    )
      .split(",")[0]
      .trim()
      .toLowerCase();

    if (originHost !== requestHost) {
      return NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403 }
      );
    }
  } catch {
    return NextResponse.json({ error: "Malformed Origin header." }, { status: 403 });
  }

  return null;
}

/**
 * Strips CR/LF characters to prevent email header injection.
 */
export function stripCrlf(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) in ExcelJS text cells.
 */
export function sanitizeExcelCell(value: string | null | undefined): string {
  if (!value) return "";
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Maps internal/database errors to safe client-facing error strings while
 * avoiding leaking table structures, SQL fragments, or stack traces.
 */
export function safeClientError(
  err: unknown,
  fallback = "An unexpected error occurred. Please try again."
): string {
  if (!err || typeof err !== "object") return fallback;
  const msg = "message" in err && typeof err.message === "string" ? err.message : "";
  const code = "code" in err && typeof err.code === "string" ? err.code : "";

  if (code === "42501") return "Permission denied for this operation.";
  if (code === "23505") return "A record with this unique value already exists.";
  if (code === "23503") return "Operation blocked because related records exist.";
  if (code === "22P02") return "Invalid input identifier or format.";

  // Preserve intentional user-facing messages raised by our atomic RPCs
  const safePrefixes = [
    "Insufficient stock",
    "Authentication required",
    "Your account is inactive",
    "You are not authorized",
    "Only the Admin",
    "Admin access required",
    "Cannot delete",
    "Discount cannot exceed",
    "Selected college",
    "Selected product",
    "Please select",
    "Please provide",
    "Please specify",
    "Add at least one",
    "No stock record exists",
    "Stock cannot become negative",
    "Quantity must be",
    "Item quantity must be",
    "Invalid payment",
    "Invalid movement",
    "Selling price cannot",
    "Unit selling price cannot",
    "Purchase quantity must",
    "Purchase unit cost",
    "Supplier name is required",
    "Student / customer",
    "Duplicate idempotency key",
    "The single Admin account",
    "An Admin account already exists",
  ];
  if (safePrefixes.some((p) => msg.startsWith(p))) {
    return msg;
  }

  return fallback;
}
