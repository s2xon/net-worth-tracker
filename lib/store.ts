import { getSupabase } from "./supabase";
import { SEED } from "./seed";
import type {
  Account,
  PlaidItem,
  Snapshot,
  Transaction,
  Vault,
} from "./types";

// Storage layer, backed by Supabase (Postgres). The public exports keep the
// same shape they had under the old file-based store so the API routes didn't
// need to change.
//
// Invariant: the Vault object returned by readVault() NEVER contains Plaid
// access tokens. Tokens live only in plaid_items.access_token and are read
// exclusively by getAccessToken() on the server. That keeps secrets out of any
// payload that could reach a client.

// ---------- row <-> domain mappers ----------

type AccountRow = {
  id: string;
  name: string;
  kind: "asset" | "debt";
  balance: number;
  apr: number;
  category: string | null;
  source: string;
  rate_type: string | null;
  plaid_item_id: string | null;
  plaid_account_id: string | null;
  institution: string | null;
  last_synced_at: string | null;
};

function rowToAccount(r: AccountRow): Account {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    balance: r.balance,
    apr: r.apr,
    category: r.category ?? undefined,
    source: r.source as Account["source"],
    rateType: (r.rate_type as Account["rateType"]) ?? undefined,
    plaidItemId: r.plaid_item_id ?? undefined,
    plaidAccountId: r.plaid_account_id ?? undefined,
    institution: r.institution ?? undefined,
    lastSyncedAt: r.last_synced_at ?? undefined,
  };
}

function accountToRow(a: Account): AccountRow {
  return {
    id: a.id,
    name: a.name,
    kind: a.kind,
    balance: a.balance,
    apr: a.apr,
    category: a.category ?? null,
    source: a.source,
    rate_type: a.rateType ?? null,
    plaid_item_id: a.plaidItemId ?? null,
    plaid_account_id: a.plaidAccountId ?? null,
    institution: a.institution ?? null,
    last_synced_at: a.lastSyncedAt ?? null,
  };
}

type TxRow = {
  id: string;
  date: string;
  account_id: string;
  amount: number;
  description: string;
  category: string | null;
  source: string;
  plaid_transaction_id: string | null;
  pending: boolean | null;
};

function rowToTx(r: TxRow): Transaction {
  return {
    id: r.id,
    date: r.date,
    accountId: r.account_id,
    amount: r.amount,
    description: r.description,
    category: r.category ?? undefined,
    source: r.source as Transaction["source"],
    plaidTransactionId: r.plaid_transaction_id ?? undefined,
    pending: r.pending ?? undefined,
  };
}

function txToRow(t: Transaction): TxRow {
  return {
    id: t.id,
    date: t.date,
    account_id: t.accountId,
    amount: t.amount,
    description: t.description,
    category: t.category ?? null,
    source: t.source,
    plaid_transaction_id: t.plaidTransactionId ?? null,
    pending: t.pending ?? null,
  };
}

type SnapRow = { date: string; balances: Record<string, number> };

function rowToSnap(r: SnapRow): Snapshot {
  return { date: r.date, balances: r.balances ?? {} };
}

// plaid_items: the safe columns (everything except access_token). writeVault
// only ever upserts these, so an existing access_token is preserved.
type ItemSafeRow = {
  item_id: string;
  institution_id: string | null;
  institution_name: string;
  account_ids: string[];
  linked_at: string | null;
  last_synced_at: string | null;
  sync_cursor: string | null;
};

const ITEM_SAFE_COLUMNS =
  "item_id,institution_id,institution_name,account_ids,linked_at,last_synced_at,sync_cursor";

function rowToItem(r: ItemSafeRow): PlaidItem {
  return {
    itemId: r.item_id,
    institutionId: r.institution_id ?? undefined,
    institutionName: r.institution_name,
    accountIds: r.account_ids ?? [],
    linkedAt: r.linked_at ?? new Date().toISOString(),
    lastSyncedAt: r.last_synced_at ?? undefined,
    syncCursor: r.sync_cursor ?? undefined,
  };
}

function itemToSafeRow(i: PlaidItem): ItemSafeRow {
  return {
    item_id: i.itemId,
    institution_id: i.institutionId ?? null,
    institution_name: i.institutionName,
    account_ids: i.accountIds,
    linked_at: i.linkedAt ?? null,
    last_synced_at: i.lastSyncedAt ?? null,
    sync_cursor: i.syncCursor ?? null,
  };
}

// ---------- vault read/write ----------

// PostgREST caps a single SELECT at 1000 rows. Page through so we get the full
// table (transactions can easily exceed 1000).
async function selectAll<T>(
  table: string,
  columns: string,
  order?: { col: string; ascending: boolean },
): Promise<T[]> {
  const sb = getSupabase();
  const PAGE = 1000;
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = sb.from(table).select(columns).range(from, from + PAGE - 1);
    if (order) q = q.order(order.col, { ascending: order.ascending });
    const { data, error } = await q;
    if (error) throw error;
    const batch = (data ?? []) as unknown as T[];
    all.push(...batch);
    if (batch.length < PAGE) break;
  }
  return all;
}

export async function readVault(): Promise<Vault> {
  const sb = getSupabase();
  const [accountRows, txRows, snapRows, itemRows, meta] = await Promise.all([
    selectAll<AccountRow>("accounts", "*"),
    selectAll<TxRow>("transactions", "*", { col: "date", ascending: false }),
    selectAll<SnapRow>("snapshots", "*"),
    selectAll<ItemSafeRow>("plaid_items", ITEM_SAFE_COLUMNS),
    sb.from("app_meta").select("last_accrued_at").eq("id", 1).maybeSingle(),
  ]);
  if (meta.error) throw meta.error;

  const accounts = accountRows.map(rowToAccount);

  // Empty database → bootstrap with the demo seed so a fresh deploy isn't blank.
  if (accounts.length === 0 && txRows.length === 0) {
    try {
      await writeVault(SEED);
    } catch {
      // Best effort. If the seed write fails (e.g. read-only key), just return
      // the seed in-memory so the UI still renders.
    }
    return SEED;
  }

  return {
    accounts,
    transactions: txRows.map(rowToTx),
    snapshots: snapRows.map(rowToSnap),
    items: itemRows.map(rowToItem),
    lastAccruedAt: meta.data?.last_accrued_at ?? new Date().toISOString(),
  };
}

// Authoritative write: the passed Vault becomes the full state. Rows absent
// from the vault are deleted, matching the old "write the whole file" semantics
// that the Plaid unlink / import-reset flows rely on.
export async function writeVault(v: Vault): Promise<void> {
  const sb = getSupabase();

  if (v.accounts.length) {
    const { error } = await sb.from("accounts").upsert(v.accounts.map(accountToRow));
    if (error) throw error;
  }
  await deleteMissing("accounts", "id", v.accounts.map((a) => a.id));

  if (v.transactions.length) {
    const { error } = await sb
      .from("transactions")
      .upsert(v.transactions.map(txToRow));
    if (error) throw error;
  }
  await deleteMissing("transactions", "id", v.transactions.map((t) => t.id));

  if (v.snapshots.length) {
    const { error } = await sb
      .from("snapshots")
      .upsert(v.snapshots.map((s) => ({ date: s.date, balances: s.balances })));
    if (error) throw error;
  }
  await deleteMissing("snapshots", "date", v.snapshots.map((s) => s.date));

  if (v.items.length) {
    // onConflict item_id updates only the safe columns, leaving access_token.
    const { error } = await sb
      .from("plaid_items")
      .upsert(v.items.map(itemToSafeRow), { onConflict: "item_id" });
    if (error) throw error;
  }
  await deleteMissing("plaid_items", "item_id", v.items.map((i) => i.itemId));

  const { error: metaErr } = await sb
    .from("app_meta")
    .upsert({ id: 1, last_accrued_at: v.lastAccruedAt });
  if (metaErr) throw metaErr;
}

// Delete every row in `table` whose `key` is not in `keep`. Done as
// read-then-delete to avoid hand-building PostgREST `in (...)` filter strings.
async function deleteMissing(
  table: string,
  key: string,
  keep: string[],
): Promise<void> {
  const sb = getSupabase();
  const { data, error } = await sb.from(table).select(key);
  if (error) throw error;
  const keepSet = new Set(keep);
  const toDelete = (data ?? [])
    .map((r) => (r as unknown as Record<string, string>)[key])
    .filter((id) => !keepSet.has(id));
  if (toDelete.length === 0) return;
  const { error: delErr } = await sb.from(table).delete().in(key, toDelete);
  if (delErr) throw delErr;
}

// ---------- access tokens (server-only, never in the Vault) ----------

export async function getAccessToken(itemId: string): Promise<string | null> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("plaid_items")
    .select("access_token")
    .eq("item_id", itemId)
    .maybeSingle();
  if (error) throw error;
  return (data?.access_token as string | null) ?? null;
}

export async function setAccessToken(
  itemId: string,
  accessToken: string,
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from("plaid_items")
    .upsert({ item_id: itemId, access_token: accessToken }, { onConflict: "item_id" });
  if (error) throw error;
}

export async function deleteAccessToken(itemId: string): Promise<void> {
  const sb = getSupabase();
  // Null the secret; writeVault handles removing the row itself on unlink.
  const { error } = await sb
    .from("plaid_items")
    .update({ access_token: null })
    .eq("item_id", itemId);
  if (error) throw error;
}
