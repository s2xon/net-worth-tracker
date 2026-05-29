import { NextResponse } from "next/server";
import { plaidClient } from "@/lib/plaid";
import { getAccessToken, readVault, writeVault } from "@/lib/store";
import type { Account, Transaction, Vault } from "@/lib/types";

export const dynamic = "force-dynamic";

// Pulls latest balances + transactions for every linked institution
// and merges into vault JSON. Called on-demand by the UI button.
export async function POST() {
  try {
    const vault = await readVault();
    if (vault.items.length === 0) {
      return NextResponse.json({ ok: true, synced: 0, note: "no items linked" });
    }

    let syncedItems = 0;
    let addedTx = 0;

    for (const item of vault.items) {
      const accessToken = await getAccessToken(item.itemId);
      if (!accessToken) continue;

      // 1. Refresh balances.
      const bal = await plaidClient.accountsGet({ access_token: accessToken });
      for (const a of bal.data.accounts) {
        const accountId = `plaid_${a.account_id}`;
        const existing = vault.accounts.find((x) => x.id === accountId);
        if (!existing) continue;
        const isDebt = existing.kind === "debt";
        const cur = a.balances.current ?? a.balances.available ?? 0;
        existing.balance = isDebt ? Math.abs(cur) : cur;
        existing.lastSyncedAt = new Date().toISOString();
      }

      // 2. Transactions via the sync endpoint (cursor-based delta).
      let cursor: string | undefined = item.syncCursor;
      let hasMore = true;
      while (hasMore) {
        const tx = await plaidClient.transactionsSync({
          access_token: accessToken,
          cursor: cursor,
        });
        for (const t of tx.data.added) {
          const id = `plaid_${t.transaction_id}`;
          if (vault.transactions.find((x) => x.id === id)) continue;
          const accountId = `plaid_${t.account_id}`;
          const acct = vault.accounts.find((a) => a.id === accountId);
          // Plaid amounts: positive = money leaving the account.
          // For asset accounts: negate so deposits show positive.
          // For debt accounts: a positive Plaid amount is a charge (new debt),
          // which we represent as negative. So negate too.
          const amount = -t.amount;
          vault.transactions.unshift({
            id,
            date: t.date,
            accountId,
            amount,
            description: t.name ?? t.merchant_name ?? "",
            category: t.personal_finance_category?.primary ?? undefined,
            source: "plaid",
            plaidTransactionId: t.transaction_id,
            pending: t.pending,
          });
          addedTx++;
        }
        for (const removed of tx.data.removed) {
          const id = `plaid_${removed.transaction_id}`;
          vault.transactions = vault.transactions.filter((x) => x.id !== id);
        }
        cursor = tx.data.next_cursor;
        hasMore = tx.data.has_more;
      }

      item.syncCursor = cursor;
      item.lastSyncedAt = new Date().toISOString();
      syncedItems++;
    }

    vault.lastAccruedAt = new Date().toISOString();
    // Add today's snapshot so the chart picks up the new balances.
    upsertTodaySnapshot(vault);

    await writeVault(vault);
    return NextResponse.json({ ok: true, syncedItems, addedTx });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: errorMessage(err) },
      { status: 500 },
    );
  }
}

function upsertTodaySnapshot(vault: Vault) {
  const today = new Date().toISOString().slice(0, 10);
  const balances: Record<string, number> = {};
  for (const a of vault.accounts) balances[a.id] = a.balance;
  vault.snapshots = [
    ...vault.snapshots.filter((s) => s.date !== today),
    { date: today, balances },
  ];
}

function errorMessage(e: unknown): string {
  if (typeof e === "object" && e && "message" in e) {
    return String((e as { message: unknown }).message);
  }
  return "unknown error";
}
