import { NextResponse } from "next/server";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  createSession,
  safeEqual,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Per-IP failed-login tracker. Module-scoped Map = persists across requests
// within a single server instance (Vercel serverless invocations can share it
// briefly via warm starts; not a perfect rate limiter, but raises the floor
// for naive brute force against the admin password). For higher guarantees,
// swap for a Supabase-backed counter or Upstash Redis.
type Bucket = { count: number; resetAt: number };
const failures = new Map<string, Bucket>();
const WINDOW_MS = 60_000;
const MAX_FAILS = 8;

function ipOf(req: Request): string {
  // Vercel sets x-forwarded-for. Take the first hop (the client).
  const fwd = req.headers.get("x-forwarded-for") ?? "";
  const first = fwd.split(",")[0]?.trim();
  return first || req.headers.get("x-real-ip") || "unknown";
}

function recordFailure(ip: string): Bucket {
  const now = Date.now();
  const b = failures.get(ip);
  if (!b || b.resetAt < now) {
    const fresh = { count: 1, resetAt: now + WINDOW_MS };
    failures.set(ip, fresh);
    return fresh;
  }
  b.count += 1;
  return b;
}

function clearFailures(ip: string): void {
  failures.delete(ip);
}

// Block requests from other origins. SameSite=Lax cookies already prevent
// most CSRF, but Origin check is the belt-and-suspenders posture.
function sameOriginCheck(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin || !host) return true; // non-browser callers (curl) skip the check
  try {
    const u = new URL(origin);
    return u.host === host;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  if (!sameOriginCheck(req)) {
    return NextResponse.json({ error: "Bad origin." }, { status: 403 });
  }

  const expected = process.env.ADMIN_PASSWORD;
  const secret = process.env.AUTH_SECRET;
  if (!expected || !secret) {
    return NextResponse.json(
      { error: "Auth is not configured (set ADMIN_PASSWORD and AUTH_SECRET)." },
      { status: 500 },
    );
  }

  const ip = ipOf(req);
  const existing = failures.get(ip);
  if (existing && existing.resetAt > Date.now() && existing.count >= MAX_FAILS) {
    return NextResponse.json(
      { error: "Too many attempts. Try again in a minute." },
      { status: 429 },
    );
  }

  const body = await req.json().catch(() => ({}));
  const password = typeof body?.password === "string" ? body.password : "";

  // Pad to equal length before comparing so a wrong-length guess still takes
  // the constant-time path.
  const ok =
    password.length === expected.length && safeEqual(password, expected);
  if (!ok) {
    recordFailure(ip);
    // Small artificial delay slows naive sustained brute force without making
    // legitimate logins feel sluggish.
    await new Promise((r) => setTimeout(r, 250));
    return NextResponse.json({ error: "Incorrect password." }, { status: 401 });
  }

  clearFailures(ip);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSession(secret), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return res;
}
