import { NextResponse } from "next/server";
import { readVault, writeVault } from "@/lib/store";
import type { Account, Transaction, Vault } from "@/lib/types";

export const dynamic = "force-dynamic";

// Heuristic: account names containing these words are debts (credit cards,
// loans). Everything else is assumed to be an asset.
const DEBT_HINTS = ["credit", "card", "loan", "mortgage", "line of credit"];

function inferKind(name: string): "asset" | "debt" {
  const n = name.toLowerCase();
  return DEBT_HINTS.some((h) => n.includes(h)) ? "debt" : "asset";
}

function idForName(name: string): string {
  return (
    "csv_" +
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
  );
}

type ImportRow = {
  date: string;
  amount: number;
  description: string;
  category?: string;
  account?: string;
  excluded?: boolean;
};

export async function POST(req: Request) {
  try {
    const { rows } = (await req.json()) as { rows: ImportRow[] };
    if (!Array.isArray(rows)) {
      return NextResponse.json(
        { error: "missing rows array" },
        { status: 400 },
      );
    }

    const vault = await readVault();

    // 1. Discover any new accounts from row.account values.
    const existingByName = new Map<string, Account>(
      vault.accounts.map((a) => [a.name.toLowerCase(), a]),
    );
    const existingById = new Map<string, Account>(
      vault.accounts.map((a) => [a.id, a]),
    );
    let addedAccounts = 0;
    for (const r of rows) {
      if (!r.account) continue;
      const key = r.account.toLowerCase();
      if (existingByName.has(key)) continue;
      const id = idForName(r.account);
      if (existingById.has(id)) continue;
      const newAcct: Account = {
        id,
        name: r.account,
        kind: inferKind(r.account),
        balance: 0, // user will refine; CSV doesn't carry balance snapshots
        apr: 0,
        category: "Imported from Copilot",
        source: "manual",
      };
      vault.accounts.push(newAcct);
      existingByName.set(key, newAcct);
      existingById.set(newAcct.id, newAcct);
      addedAccounts++;
    }

    // 2. Convert rows → transactions. Dedup against existing tx with the same
    //    (date, amount, description, accountId).
    const dedupKey = (
      d: string,
      a: number,
      desc: string,
      acct: string,
    ) => `${d}|${a.toFixed(2)}|${desc.toLowerCase()}|${acct}`;
    const existingKeys = new Set(
      vault.transactions.map((t) =>
        dedupKey(t.date, t.amount, t.description, t.accountId),
      ),
    );

    let addedTx = 0;
    let skippedExcluded = 0;
    let skippedDup = 0;

    for (const r of rows) {
      if (r.excluded) {
        skippedExcluded++;
        continue;
      }
      const acctName = r.account ?? "Imported";
      const acct = existingByName.get(acctName.toLowerCase());
      const accountId = acct?.id ?? idForName(acctName);

      // For debt accounts, Copilot's negative amount = a charge (new debt).
      // We store transactions as displayed in the asset frame: keep sign as-is.
      const key = dedupKey(r.date, r.amount, r.description, accountId);
      if (existingKeys.has(key)) {
        skippedDup++;
        continue;
      }
      existingKeys.add(key);

      const txId = `tx_${r.date}_${Math.random().toString(36).slice(2, 8)}`;
      const tx: Transaction = {
        id: txId,
        date: r.date,
        accountId,
        amount: r.amount,
        description: r.description || "(no description)",
        category: r.category || undefined,
        source: "manual",
      };
      vault.transactions.push(tx);
      addedTx++;

      // Also update the running balance on the matched account so the
      // headline + chart reflect the import. Asset: +amount adds; Debt:
      // negative amount = new debt = balance goes up.
      const a = existingById.get(accountId);
      if (a) {
        if (a.kind === "asset") {
          a.balance = Math.max(0, a.balance + r.amount);
        } else {
          a.balance = Math.max(0, a.balance + Math.abs(Math.min(0, r.amount)) - Math.max(0, r.amount));
        }
      }
    }

    // 3. Add a snapshot for today reflecting post-import balances.
    upsertTodaySnapshot(vault);
    vault.lastAccruedAt = new Date().toISOString();

    // 4. Sort transactions newest-first for display.
    vault.transactions.sort((a, b) => b.date.localeCompare(a.date));

    await writeVault(vault);

    return NextResponse.json({
      ok: true,
      addedAccounts,
      addedTx,
      skippedExcluded,
      skippedDup,
    });
  } catch (err: unknown) {
    const msg =
      typeof err === "object" && err && "message" in err
        ? String((err as { message: unknown }).message)
        : "unknown error";
    return NextResponse.json({ error: msg }, { status: 500 });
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
