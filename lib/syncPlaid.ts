// Shared Plaid-sync logic. Extracted from /api/plaid/sync so the cron endpoint
// and the existing on-demand sync route can both call it without duplicating
// the merge logic.

import { plaidClient } from "./plaid";
import { getAccessToken, readVault, writeVault } from "./store";
import type { Vault } from "./types";

export type SyncResult = {
  syncedItems: number;
  addedTx: number;
  removedTx: number;
};

export async function syncAllPlaidItems(): Promise<SyncResult> {
  const vault = await readVault();
  if (vault.items.length === 0) {
    return { syncedItems: 0, addedTx: 0, removedTx: 0 };
  }

  let syncedItems = 0;
  let addedTx = 0;
  let removedTx = 0;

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
        cursor,
      });
      for (const t of tx.data.added) {
        const id = `plaid_${t.transaction_id}`;
        if (vault.transactions.find((x) => x.id === id)) continue;
        const accountId = `plaid_${t.account_id}`;
        // Plaid amounts: positive = money leaving the account. We negate so
        // asset deposits show positive and debt charges show negative.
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
        const before = vault.transactions.length;
        vault.transactions = vault.transactions.filter((x) => x.id !== id);
        if (vault.transactions.length < before) removedTx++;
      }
      cursor = tx.data.next_cursor;
      hasMore = tx.data.has_more;
    }

    item.syncCursor = cursor;
    item.lastSyncedAt = new Date().toISOString();
    syncedItems++;
  }

  vault.lastAccruedAt = new Date().toISOString();
  upsertTodaySnapshot(vault);
  await writeVault(vault);

  return { syncedItems, addedTx, removedTx };
}

export function upsertTodaySnapshot(vault: Vault): void {
  const today = new Date().toISOString().slice(0, 10);
  const balances: Record<string, number> = {};
  for (const a of vault.accounts) balances[a.id] = a.balance;
  vault.snapshots = [
    ...vault.snapshots.filter((s) => s.date !== today),
    { date: today, balances },
  ];
}
