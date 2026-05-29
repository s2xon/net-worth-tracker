import { NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/cronAuth";
import { syncAllPlaidItems } from "@/lib/syncPlaid";

export const dynamic = "force-dynamic";

// Vercel cron target. Pulls fresh balances + transactions from every linked
// Plaid institution. Schedule lives in vercel.json. No-op (with a "no items"
// note) until you've linked something via /api/plaid/exchange.
export async function GET(req: Request) {
  const denied = checkCronAuth(req);
  if (denied) return denied;
  try {
    const r = await syncAllPlaidItems();
    return NextResponse.json({ ok: true, ...r });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
