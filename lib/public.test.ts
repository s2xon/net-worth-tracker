import { describe, expect, it } from "vitest";
import { toPublicVault } from "./public";
import type { Vault } from "./types";

// A worst-case vault: every field that must NOT leak is populated with a
// recognizable secret string so we can assert it's absent from the output.
const VAULT: Vault = {
  accounts: [
    {
      id: "plaid_AB12_SECRET_ACCT",
      name: "Everyday Checking ····6789",
      kind: "asset",
      balance: 1234.56,
      apr: 0,
      category: "Checking",
      source: "plaid",
      plaidItemId: "item_SECRET",
      plaidAccountId: "acct_SECRET",
      institution: "Chase Bank NA",
      lastSyncedAt: "2099-01-01T00:00:00.000Z",
    },
    {
      id: "loan-private",
      name: "Big Student Loan #0402",
      kind: "debt",
      balance: 24000,
      apr: 0.1575,
      rateType: "fixed",
      category: "Private student loan",
      source: "hardcoded",
    },
  ],
  transactions: [
    {
      id: "plaid_tx_SECRETID",
      date: "2026-05-02",
      accountId: "plaid_AB12_SECRET_ACCT",
      amount: -5.25,
      description: "Starbucks Store 123",
      category: "Food",
      source: "plaid",
      plaidTransactionId: "txn_SECRET",
      pending: true,
    },
    {
      id: "tx-p2p",
      date: "2026-05-03",
      accountId: "loan-private",
      amount: -50,
      description: "Zelle payment to Jane Doe",
      category: "Transfer",
      source: "manual",
    },
  ],
  snapshots: [
    {
      date: "2026-05-02",
      balances: {
        "plaid_AB12_SECRET_ACCT": 1000,
        "loan-private": 24000,
        "ghost_removed_acct": 999, // account no longer exists
      },
    },
  ],
  items: [],
  lastAccruedAt: "2026-05-03T12:00:00.000Z",
};

const ACCOUNT_KEYS = new Set([
  "id",
  "name",
  "kind",
  "balance",
  "apr",
  "category",
  "rateType",
]);

// Transactions may expose only: the merchant (description), the money (amount),
// the date, plus the structural id/accountId/category. Nothing else.
const TX_KEYS = new Set([
  "id",
  "date",
  "accountId",
  "amount",
  "description",
  "category",
]);

const FORBIDDEN_SUBSTRINGS = [
  "plaid_AB12_SECRET_ACCT", // real internal / Plaid account id
  "item_SECRET", // Plaid item id
  "acct_SECRET", // Plaid account id
  "txn_SECRET", // Plaid transaction id
  "plaid_tx_SECRETID",
  "6789", // account mask
  "0402", // account-number fragment in a name
  "Chase Bank NA", // institution
  "Jane Doe", // third-party name in a P2P transfer
  "ghost_removed_acct", // stale snapshot key
  "lastSyncedAt",
  "plaidTransactionId",
  "institution",
  "pending",
  "access_token",
  "accessToken",
  "syncCursor",
];

describe("toPublicVault sanitization", () => {
  const pub = toPublicVault(VAULT);
  const json = JSON.stringify(pub);

  it("emits no forbidden substrings anywhere in the payload", () => {
    for (const s of FORBIDDEN_SUBSTRINGS) {
      expect(json, `payload must not contain "${s}"`).not.toContain(s);
    }
  });

  it("exposes only allowlisted account fields", () => {
    for (const a of pub.accounts) {
      for (const key of Object.keys(a)) {
        expect(ACCOUNT_KEYS.has(key), `unexpected account key "${key}"`).toBe(
          true,
        );
      }
    }
  });

  it("remaps account ids to opaque ids", () => {
    for (const a of pub.accounts) {
      expect(a.id).toMatch(/^a\d+$/);
    }
  });

  it("strips account-number fragments / masks from names", () => {
    const names = pub.accounts.map((a) => a.name).sort();
    expect(names).toEqual(["Big Student Loan", "Everyday Checking"]);
  });

  it("exposes only merchant, money, and date on transactions", () => {
    for (const t of pub.transactions) {
      for (const key of Object.keys(t)) {
        expect(TX_KEYS.has(key), `unexpected transaction key "${key}"`).toBe(
          true,
        );
      }
    }
  });

  it("keeps real merchant names but preserves money + date exactly", () => {
    const starbucks = pub.transactions.find((t) => t.amount === -5.25);
    expect(starbucks?.description).toBe("Starbucks Store 123");
    expect(starbucks?.date).toBe("2026-05-02");
    expect(starbucks?.id).toMatch(/^t\d+$/);
    expect(starbucks?.accountId).toMatch(/^a\d+$/);
  });

  it("collapses peer-to-peer transfers so no third-party name leaks", () => {
    const p2p = pub.transactions.find((t) => t.amount === -50);
    expect(p2p?.description).toBe("Zelle transfer");
  });

  it("balances are preserved on accounts (the money still shows)", () => {
    const checking = pub.accounts.find((a) => a.name === "Everyday Checking");
    expect(checking?.balance).toBe(1234.56);
    const loan = pub.accounts.find((a) => a.name === "Big Student Loan");
    expect(loan?.balance).toBe(24000);
    expect(loan?.apr).toBe(0.1575);
  });

  it("re-keys snapshot balances to opaque ids and drops removed accounts", () => {
    const snap = pub.snapshots[0];
    expect(snap.date).toBe("2026-05-02");
    // Two live accounts kept, the ghost dropped.
    expect(Object.keys(snap.balances)).toHaveLength(2);
    for (const key of Object.keys(snap.balances)) {
      expect(key).toMatch(/^a\d+$/);
    }
  });
});

describe("redaction covers the common P2P platforms", () => {
  const cases: [string, string][] = [
    ["Venmo - cashout from Bob", "Venmo transfer"],
    ["ZELLE TO SOMEONE", "Zelle transfer"],
    ["Cash App *Jane", "Cash App transfer"],
    ["PayPal Instant Transfer", "PayPal transfer"],
    ["Apple Cash sent", "Apple Cash transfer"],
    ["STARBUCKS #456", "STARBUCKS #456"], // a real merchant is untouched
  ];
  for (const [input, expected] of cases) {
    it(`"${input}" -> "${expected}"`, () => {
      const v: Vault = {
        ...VAULT,
        accounts: [VAULT.accounts[0]],
        snapshots: [],
        transactions: [
          {
            id: "x",
            date: "2026-01-01",
            accountId: VAULT.accounts[0].id,
            amount: -1,
            description: input,
            source: "manual",
          },
        ],
      };
      expect(toPublicVault(v).transactions[0].description).toBe(expected);
    });
  }
});
