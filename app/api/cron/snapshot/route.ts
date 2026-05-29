import { NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/cronAuth";
import { readVault, writeVault } from "@/lib/store";
import { upsertTodaySnapshot } from "@/lib/syncPlaid";

export const dynamic = "force-dynamic";

// Daily snapshot of current account balances. Runs regardless of Plaid state —
// even without Plaid, the loans' compounded balances are captured each day so
// the chart builds a clean history over time. Idempotent: re-running on the
// same day overwrites today's snapshot rather than duplicating it.
export async function GET(req: Request) {
  const denied = checkCronAuth(req);
  if (denied) return denied;
  try {
    const vault = await readVault();

    // Compound forward to NOW so the snapshot reflects accrued interest since
    // the last accrual point, not the stale balance.
    const last = new Date(vault.lastAccruedAt);
    const ms = Date.now() - last.getTime();
    const days = ms / (1000 * 60 * 60 * 24);
    if (days > 0) {
      for (const a of vault.accounts) {
        if (a.apr === 0) continue;
        a.balance = a.balance * Math.pow(1 + a.apr / 365, days);
      }
      vault.lastAccruedAt = new Date().toISOString();
    }

    upsertTodaySnapshot(vault);
    await writeVault(vault);

    const today = new Date().toISOString().slice(0, 10);
    return NextResponse.json({
      ok: true,
      snapshotDate: today,
      accounts: vault.accounts.length,
      accruedDays: Number(days.toFixed(4)),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
