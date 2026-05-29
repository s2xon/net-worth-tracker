import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";

// Next.js 16 renamed the `middleware` convention to `proxy`. Same behavior:
// this runs before every matched request and gates the admin surface.
//
// Public surface — readable by anyone:
//   /          public dashboard (sanitized data)
//   /widget    OBS overlay (sanitized data)
//   /login     password form
//   /api/public  sanitized read endpoint
//   /api/login, /api/logout  auth endpoints
//
// Everything else (the raw /api/data, all /api/plaid/*, /api/import, and the
// /import page) requires a valid session.
const PUBLIC_PAGES = new Set(["/", "/widget", "/login"]);
// /api/cron/* is listed here so Vercel's unauthenticated cron caller can reach
// it; each cron route self-verifies the CRON_SECRET bearer token internally
// via lib/cronAuth.ts. Without that header, the cron route still returns 401.
const PUBLIC_API_PREFIXES = [
  "/api/public",
  "/api/login",
  "/api/logout",
  "/api/cron",
];

function isPublic(pathname: string): boolean {
  if (PUBLIC_PAGES.has(pathname)) return true;
  return PUBLIC_API_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p + "/"),
  );
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (isPublic(pathname)) return NextResponse.next();

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const authed = await verifySession(process.env.AUTH_SECRET ?? "", token);
  if (authed) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.searchParams.set("next", pathname);
  return NextResponse.redirect(url);
}

export const config = {
  // Run on everything except Next internals and static asset files.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|woff2?)$).*)",
  ],
};
