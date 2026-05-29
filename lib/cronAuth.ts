// Authentication for unattended cron endpoints. Vercel cron sends
// `Authorization: Bearer <CRON_SECRET>` automatically when CRON_SECRET is
// configured as an env var. We accept that, plus an explicit X-Cron-Secret
// header (handy for triggering from curl during local testing).
//
// IMPORTANT: cron endpoints are listed as "public" in proxy.ts (so the session
// gate doesn't reject the unauthenticated cron call) but they SELF-VERIFY via
// this check. Without a matching secret, every cron route returns 401.

import { NextResponse } from "next/server";

export function checkCronAuth(req: Request): NextResponse | null {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: "CRON_SECRET not configured" },
      { status: 500 },
    );
  }
  const bearer = req.headers.get("authorization") ?? "";
  const xHeader = req.headers.get("x-cron-secret") ?? "";
  const expectedBearer = `Bearer ${expected}`;
  if (bearer !== expectedBearer && xHeader !== expected) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}
