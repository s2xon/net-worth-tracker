export type AccountKind = "asset" | "debt";

// Source of where the balance came from. "manual" = you type it.
// "plaid" = pulled from a linked institution. "hardcoded" = lives in seed (loans).
export type AccountSource = "manual" | "plaid" | "hardcoded";

export type Account = {
  id: string;
  name: string;
  kind: AccountKind;
  balance: number; // Positive number. For debts, the amount owed.
  apr: number; // Annual rate as decimal. 0 = no accrual.
  category?: string;
  source: AccountSource;
  // For debts: fixed vs variable APR (display badge only — math is identical).
  rateType?: "fixed" | "variable";
  // Plaid linkage (only set when source === "plaid")
  plaidItemId?: string;
  plaidAccountId?: string;
  institution?: string;
  // Used to decide if the displayed balance is stale
  lastSyncedAt?: string;
};

export type Snapshot = {
  date: string; // ISO date yyyy-mm-dd
  balances: Record<string, number>;
};

export type Transaction = {
  id: string;
  date: string;
  accountId: string;
  amount: number; // Positive = inflow to asset / paydown of debt. Negative = outflow / new debt.
  description: string;
  category?: string;
  source: "manual" | "plaid";
  // Plaid's transaction id, used for dedupe
  plaidTransactionId?: string;
  pending?: boolean;
};

export type PlaidItem = {
  itemId: string;
  institutionId?: string;
  institutionName: string;
  // Account ids (Account.id) belonging to this item — used on disconnect
  accountIds: string[];
  linkedAt: string;
  lastSyncedAt?: string;
  // Plaid's `transactions sync` cursor — pass it on the next call to get only new tx
  syncCursor?: string;
};

export type Vault = {
  accounts: Account[];
  snapshots: Snapshot[];
  transactions: Transaction[];
  items: PlaidItem[];
  lastAccruedAt: string;
};
