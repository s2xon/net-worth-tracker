// One-shot: parse a Copilot CSV and merge into the live Supabase DB. Mirrors
// /api/import/route.ts but bypasses the HTTP layer / session auth so it can
// run from the terminal.
//
// Usage:
//   ./node_modules/.bin/tsx scripts/import.ts [csv-path]
//   defaults to ~/Downloads/transactions.csv

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { detectMapping, parseCSV, rowsToTransactions } from "../lib/csv";

const DEBT_HINTS = ["credit", "card", "loan", "mortgage", "visa", "line of credit"];

function inferKind(name: string): "asset" | "debt" {
  const n = name.toLowerCase();
  return DEBT_HINTS.some((h) => n.includes(h)) ? "debt" : "asset";
}

function idForName(name: string): string {
  return (
    "csv_" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  );
}

async function main() {
  const csvPath =
    process.argv[2] ?? join(homedir(), "Downloads/transactions.csv");

  // --- env ---
  const envText = readFileSync(".env.local", "utf8");
  const env: Record<string, string> = {};
  for (const line of envText.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq < 0) continue;
    env[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
  }
  const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // --- parse ---
  const text = readFileSync(csvPath, "utf8");
  const matrix = parseCSV(text);
  const mapping = detectMapping(matrix[0]);
  const { parsed: rows, errors } = rowsToTransactions(matrix, mapping, {
    includeExcluded: true,
  });
  console.log(`parsed ${rows.length} rows from ${csvPath}`);
  console.log(
    `  isCopilot=${mapping.isCopilot}, bad rows skipped=${errors.length}`,
  );

  // --- merge logic (same shape as /api/import/route.ts) ---

  // 1. Load existing accounts.
  const { data: existingAccts } = await sb.from("accounts").select("*");
  const existingByName = new Map<
    string,
    { id: string; kind: string; balance: number }
  >();
  const existingById = new Map<
    string,
    { id: string; kind: string; balance: number }
  >();
  for (const a of existingAccts ?? []) {
    existingByName.set((a.name as string).toLowerCase(), {
      id: a.id as string,
      kind: a.kind as string,
      balance: Number(a.balance),
    });
    existingById.set(a.id as string, {
      id: a.id as string,
      kind: a.kind as string,
      balance: Number(a.balance),
    });
  }

  // 2. Discover new accounts from row.account values, insert them.
  // Track which ids were newly created — balance-from-delta math is only
  // applied to those. Existing accounts have user-maintained balances that we
  // do NOT want to clobber on a re-import.
  const newAccountInserts: Array<Record<string, unknown>> = [];
  const freshlyCreated = new Set<string>();
  let addedAccounts = 0;
  for (const r of rows) {
    if (!r.account) continue;
    const key = r.account.toLowerCase();
    if (existingByName.has(key)) continue;
    const id = idForName(r.account);
    if (existingById.has(id)) continue;
    const kind = inferKind(r.account);
    newAccountInserts.push({
      id,
      name: r.account,
      kind,
      balance: 0,
      apr: 0,
      category: "Imported from Copilot",
      source: "manual",
    });
    existingByName.set(key, { id, kind, balance: 0 });
    existingById.set(id, { id, kind, balance: 0 });
    freshlyCreated.add(id);
    addedAccounts++;
  }
  if (newAccountInserts.length > 0) {
    const { error } = await sb.from("accounts").insert(newAccountInserts);
    if (error) throw error;
  }
  console.log(`  added ${addedAccounts} new accounts`);

  // 3. Load existing transactions to build a dedupe set.
  const { data: existingTx } = await sb
    .from("transactions")
    .select("date,amount,description,account_id");
  const dedup = new Set(
    (existingTx ?? []).map(
      (t) =>
        `${t.date}|${Number(t.amount).toFixed(2)}|${(t.description as string).toLowerCase()}|${t.account_id}`,
    ),
  );

  // 4. Convert rows → tx inserts, track balance deltas per account.
  const txInserts: Array<Record<string, unknown>> = [];
  const balanceDeltas = new Map<string, number>();
  let skippedExcluded = 0;
  let skippedDup = 0;

  for (const r of rows) {
    if (r.excluded) {
      // We allow excluded in the parser (includeExcluded=true). Only honor the
      // flag here if you want to mirror Copilot's UI behavior exactly. Leaving
      // commented so you import EVERYTHING.
      // skippedExcluded++; continue;
    }
    const acctName = r.account ?? "Imported";
    const acct = existingByName.get(acctName.toLowerCase());
    const accountId = acct?.id ?? idForName(acctName);
    const key = `${r.date}|${r.amount.toFixed(2)}|${r.description.toLowerCase()}|${accountId}`;
    if (dedup.has(key)) {
      skippedDup++;
      continue;
    }
    dedup.add(key);

    const txId = `tx_${r.date}_${Math.random().toString(36).slice(2, 8)}`;
    txInserts.push({
      id: txId,
      date: r.date,
      account_id: accountId,
      amount: r.amount,
      description: r.description || "(no description)",
      category: r.category ?? null,
      source: "manual",
    });

    const kind = existingById.get(accountId)?.kind ?? "asset";
    const delta = kind === "asset" ? r.amount : -r.amount;
    balanceDeltas.set(accountId, (balanceDeltas.get(accountId) ?? 0) + delta);
  }

  // 5. Insert transactions in batches.
  const BATCH = 500;
  for (let i = 0; i < txInserts.length; i += BATCH) {
    const slice = txInserts.slice(i, i + BATCH);
    const { error } = await sb.from("transactions").insert(slice);
    if (error) throw error;
  }
  console.log(`  inserted ${txInserts.length} transactions`);
  console.log(`  skipped: excluded=${skippedExcluded}, duplicates=${skippedDup}`);

  // 6. Apply balance deltas ONLY to accounts created in this run. Existing
  //    accounts have user-set balances (via ./cli set-balance) — leave them
  //    alone so re-importing doesn't compound the deltas onto a manual truth.
  let balancesUpdated = 0;
  for (const [acctId, delta] of balanceDeltas) {
    if (!freshlyCreated.has(acctId)) continue;
    const cur = existingById.get(acctId);
    if (!cur) continue;
    const next = Math.max(0, cur.balance + delta);
    await sb.from("accounts").update({ balance: next }).eq("id", acctId);
    existingById.set(acctId, { ...cur, balance: next });
    balancesUpdated++;
  }
  console.log(
    `  updated balances on ${balancesUpdated} freshly-created accounts (existing balances preserved)`,
  );

  // 7. Snapshot today.
  const today = new Date().toISOString().slice(0, 10);
  const balances: Record<string, number> = {};
  for (const [, a] of existingById) balances[a.id] = a.balance;
  await sb.from("snapshots").upsert({ date: today, balances });
  await sb
    .from("app_meta")
    .upsert({ id: 1, last_accrued_at: new Date().toISOString() });

  console.log("done.");
}

main().catch((err) => {
  console.error("error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
