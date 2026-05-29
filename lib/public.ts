import type { Vault } from "./types";

// Sanitization layer for the PUBLIC, unauthenticated read path (/api/public).
//
// IMPORTANT: /api/public returns JSON that anyone can fetch directly. The
// security boundary is this payload, not the UI — so anything sensitive must
// be removed HERE, not just hidden in a component.
//
// Shown publicly (fine to display): balances, APRs, account kind/category,
// account names, the net-worth series, and transactions (merchant + amount +
// date + category — merchant names like "Starbucks" are OK to show).
//
// Removed here and never present in the payload:
//   - Plaid access tokens (never enter a Vault to begin with)
//   - Plaid item/account/institution IDs, sync cursors
//   - account-number fragments / masks in account names
//   - real internal IDs (which embed Plaid account IDs) — remapped to opaque ids
//   - a third party's name in peer-to-peer transfer descriptions (e.g.
//     "Zelle to Jane Doe") — collapsed to the platform name

export type PublicAccount = {
  id: string; // opaque, e.g. "a0"
  name: string; // number fragments stripped
  kind: "asset" | "debt";
  balance: number;
  apr: number;
  category?: string;
  rateType?: "fixed" | "variable";
};

export type PublicTransaction = {
  id: string; // opaque
  date: string;
  accountId: string; // opaque, matches PublicAccount.id
  amount: number;
  description: string;
  category?: string;
};

export type PublicSnapshot = {
  date: string;
  balances: Record<string, number>; // keyed by opaque account id
};

export type PublicVault = {
  accounts: PublicAccount[];
  transactions: PublicTransaction[];
  snapshots: PublicSnapshot[];
  lastAccruedAt: string;
};

// Strip a trailing account-number fragment / mask from a display name:
// "Checking ····1234", "Card •••• 9921", "Loan Acct #5678", "Savings *4321".
const MASK_RE = /\s*[#*·•．.\-–—]+\s*\d{2,}\s*$/u;

function stripName(name: string): string {
  const cleaned = name.replace(MASK_RE, "").trim();
  return cleaned.length > 0 ? cleaned : "Account";
}

// Peer-to-peer transfers often embed another person's name. Collapse the whole
// description to the platform so no third-party name is published. Merchants
// (no P2P keyword) pass through unchanged.
const P2P = [
  { re: /venmo/i, label: "Venmo transfer" },
  { re: /zelle/i, label: "Zelle transfer" },
  { re: /cash\s?app|square\s?cash/i, label: "Cash App transfer" },
  { re: /paypal/i, label: "PayPal transfer" },
  { re: /apple\s?cash/i, label: "Apple Cash transfer" },
];

function redactDescription(desc: string): string {
  for (const { re, label } of P2P) {
    if (re.test(desc)) return label;
  }
  return desc;
}

export function toPublicVault(v: Vault): PublicVault {
  // Stable real-id -> opaque-id map (sorted for determinism).
  const realIds = [...v.accounts.map((a) => a.id)].sort();
  const idMap = new Map<string, string>();
  realIds.forEach((real, i) => idMap.set(real, `a${i}`));
  const opaque = (realId: string) => idMap.get(realId) ?? "a?";

  const accounts: PublicAccount[] = v.accounts.map((a) => ({
    id: opaque(a.id),
    name: stripName(a.name),
    kind: a.kind,
    balance: a.balance,
    apr: a.apr,
    category: a.category,
    rateType: a.rateType,
  }));

  const transactions: PublicTransaction[] = v.transactions.map((t, i) => ({
    id: `t${i}`,
    date: t.date,
    accountId: opaque(t.accountId),
    amount: t.amount,
    description: redactDescription(t.description),
    category: t.category,
  }));

  const snapshots: PublicSnapshot[] = v.snapshots.map((s) => {
    const balances: Record<string, number> = {};
    for (const [realId, bal] of Object.entries(s.balances)) {
      const key = idMap.get(realId);
      if (key) balances[key] = bal; // drop balances for removed/unknown accounts
    }
    return { date: s.date, balances };
  });

  return { accounts, transactions, snapshots, lastAccruedAt: v.lastAccruedAt };
}
