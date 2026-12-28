import { NextResponse } from "next/server";

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5000;

function cleanup(now: number, windowMs: number) {
  if (buckets.size <= MAX_BUCKETS) return;
  for (const [key, bucket] of buckets.entries()) {
    const alive = bucket.timestamps.filter((t) => now - t < windowMs);
    if (alive.length === 0) {
      buckets.delete(key);
    } else {
      bucket.timestamps = alive;
    }
  }
}

export function getClientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim() || "unknown";
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "unknown";
}

/**
 * Sliding-window in-memory rate limiter (single-instance burst protection).
 * For multi-region Vercel serverless deployments, email resends are ALSO
 * rate-limited via PostgreSQL `email_logs`.
 */
export function checkRateLimit(options: {
  key: string;
  limit: number;
  windowMs: number;
}): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  cleanup(now, options.windowMs);

  const existing = buckets.get(options.key);
  const recent = (existing?.timestamps ?? []).filter(
    (t) => now - t < options.windowMs
  );

  if (recent.length >= options.limit) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(
      1,
      Math.ceil((options.windowMs - (now - oldest)) / 1000)
    );
    buckets.set(options.key, { timestamps: recent });
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  buckets.set(options.key, { timestamps: recent });
  return { allowed: true, retryAfterSec: 0 };
}

export function rateLimitResponse(retryAfterSec: number): NextResponse {
  return NextResponse.json(
    { error: `Too many requests. Please try again in ${retryAfterSec} seconds.` },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSec),
        "Cache-Control": "no-store",
      },
    }
  );
}
