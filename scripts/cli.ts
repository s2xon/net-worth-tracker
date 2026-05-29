// CLI for adding transactions directly to the Supabase store. Use until
// Plaid is wired up. Run via `./cli` or `npm run cli -- <args>`.
//
//   ./cli add "Starbucks" -6.25 --account adv-safebalance
//   ./cli add "Paycheck Biamp" +1670 --account adv-safebalance --date 2026-05-22
//   ./cli add                           (interactive — prompts for each field)
//   ./cli accounts                       (list account ids + balances)
//   ./cli list 20                        (last 20 transactions)
//   ./cli help
//
// Reads SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.local.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { join } from "node:path";
import { stdin as input, stdout as output } from "node:process";

// ---------- env ----------
function loadEnv(): Record<string, string> {
  try {
    const raw = readFileSync(join(process.cwd(), ".env.local"), "utf8");
    const env: Record<string, string> = {};
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0) continue;
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      env[k] = v;
    }
    return env;
  } catch {
    return {};
  }
}

function client(): SupabaseClient {
  const env = loadEnv();
  const url = env.SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key =
    env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error(
      "missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY — set them in .env.local",
    );
    process.exit(1);
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// ---------- helpers ----------
function parseAmount(raw: string): number {
  const cleaned = raw.trim().replace(/[$,\s]/g, "").replace(/^\+/, "");
  const n = parseFloat(cleaned);
  if (!Number.isFinite(n)) throw new Error(`bad amount: "${raw}"`);
  return n;
}

function parseDate(raw: string): string {
  if (!raw) return new Date().toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  // M/D/YYYY accepted as a convenience
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const yr = m[3].length === 2 ? "20" + m[3] : m[3];
    return `${yr}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  const d = new Date(raw);
  if (Number.isFinite(d.getTime())) return d.toISOString().slice(0, 10);
  throw new Error(`bad date: "${raw}"`);
}

function fmtMoney(n: number): string {
  const sign = n < 0 ? "-" : "+";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

// Argument shape: positional first (description, amount), flags anywhere.
type ParsedArgs = {
  positional: string[];
  flags: Record<string, string | boolean>;
};

function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

// ---------- commands ----------
type AccountRow = {
  id: string;
  name: string;
  kind: "asset" | "debt";
  balance: number;
};

async function listAccounts(sb: SupabaseClient): Promise<AccountRow[]> {
  const { data, error } = await sb
    .from("accounts")
    .select("id,name,kind,balance")
    .order("kind", { ascending: false })
    .order("name");
  if (error) throw error;
  return (data ?? []) as AccountRow[];
}

async function cmdAccounts(sb: SupabaseClient) {
  const accts = await listAccounts(sb);
  if (accts.length === 0) {
    console.log("no accounts");
    return;
  }
  const widest = Math.max(...accts.map((a) => a.id.length));
  console.log("");
  for (const a of accts) {
    const color = a.kind === "debt" ? "\x1b[31m" : "\x1b[32m"; // red / green
    const reset = "\x1b[0m";
    console.log(
      `  ${a.id.padEnd(widest)}   ${color}${a.kind.padEnd(5)}${reset}  ` +
        `${a.balance.toFixed(2).padStart(12)}   ${a.name}`,
    );
  }
  console.log("");
}

async function cmdList(sb: SupabaseClient, limit: number) {
  const { data, error } = await sb
    .from("transactions")
    .select("id,date,account_id,amount,description,category")
    .order("date", { ascending: false })
    .limit(limit);
  if (error) throw error;
  if (!data || data.length === 0) {
    console.log("no transactions");
    return;
  }
  console.log("");
  for (const t of data) {
    const sign = t.amount >= 0 ? "\x1b[32m+" : "\x1b[31m";
    const reset = "\x1b[0m";
    console.log(
      `  ${t.date}  ${sign}${t.amount.toFixed(2).padStart(10)}${reset}  ` +
        `${(t.description ?? "").slice(0, 40).padEnd(42)} ${t.account_id}`,
    );
  }
  console.log("");
}

type AddInput = {
  description: string;
  amount: number;
  accountId: string;
  date: string;
  category?: string;
};

async function addTransaction(sb: SupabaseClient, input: AddInput) {
  // 1. Verify the account exists.
  const { data: acctRows, error: acctErr } = await sb
    .from("accounts")
    .select("id,kind,balance")
    .eq("id", input.accountId)
    .maybeSingle();
  if (acctErr) throw acctErr;
  if (!acctRows) {
    throw new Error(
      `account not found: "${input.accountId}". run \`./cli accounts\` to see valid ids.`,
    );
  }

  const txId = `cli_${input.date}_${Math.random().toString(36).slice(2, 8)}`;
  const { error: insErr } = await sb.from("transactions").insert({
    id: txId,
    date: input.date,
    account_id: input.accountId,
    amount: input.amount,
    description: input.description,
    category: input.category ?? null,
    source: "manual",
  });
  if (insErr) throw insErr;

  // 2. Adjust the account balance. Asset: balance += amount. Debt: balance -= amount
  //    (a negative amount on a debt = new charge = balance goes up).
  const delta =
    acctRows.kind === "asset" ? input.amount : -input.amount;
  const newBalance = Math.max(0, acctRows.balance + delta);
  const { error: updErr } = await sb
    .from("accounts")
    .update({ balance: newBalance })
    .eq("id", input.accountId);
  if (updErr) throw updErr;

  // 3. Upsert today's snapshot reflecting the new account balances.
  const { data: allAccts, error: snapErr } = await sb
    .from("accounts")
    .select("id,balance");
  if (snapErr) throw snapErr;
  const balances: Record<string, number> = {};
  for (const a of allAccts ?? []) balances[a.id as string] = a.balance as number;
  const today = new Date().toISOString().slice(0, 10);
  const { error: snapUpsertErr } = await sb
    .from("snapshots")
    .upsert({ date: today, balances });
  if (snapUpsertErr) throw snapUpsertErr;

  // 4. Bump app_meta.last_accrued_at so the live-tick base date matches.
  await sb
    .from("app_meta")
    .upsert({ id: 1, last_accrued_at: new Date().toISOString() });

  return { txId, newBalance };
}

async function prompt(question: string, defaultValue?: string): Promise<string> {
  const rl = createInterface({ input, output });
  const suffix = defaultValue ? ` [${defaultValue}]` : "";
  const ans = await rl.question(`${question}${suffix}: `);
  rl.close();
  return ans.trim() || defaultValue || "";
}

async function cmdAdd(sb: SupabaseClient, args: ParsedArgs) {
  let description = args.positional[1];
  let amountRaw = args.positional[2];
  let accountId = (args.flags.account as string) ?? "";
  let dateRaw = (args.flags.date as string) ?? "";
  const category = args.flags.category as string | undefined;

  // Interactive fill-in for any missing fields.
  const accts = await listAccounts(sb);

  if (!description) {
    description = await prompt("description");
    if (!description) {
      console.error("description required");
      process.exit(1);
    }
  }
  if (!amountRaw) {
    amountRaw = await prompt("amount (e.g. -6.25 or +1670)");
    if (!amountRaw) {
      console.error("amount required");
      process.exit(1);
    }
  }
  if (!accountId) {
    console.log("\navailable accounts:");
    for (const a of accts) console.log(`  ${a.id}  (${a.name})`);
    accountId = await prompt("\naccount id");
    if (!accountId) {
      console.error("account id required");
      process.exit(1);
    }
  }
  if (!dateRaw) {
    dateRaw = await prompt("date", new Date().toISOString().slice(0, 10));
  }

  const amount = parseAmount(amountRaw);
  const date = parseDate(dateRaw);

  const { txId, newBalance } = await addTransaction(sb, {
    description,
    amount,
    accountId,
    date,
    category,
  });

  const acct = accts.find((a) => a.id === accountId);
  console.log("");
  console.log(`  ✓ ${date}  ${fmtMoney(amount)}  ${description}`);
  console.log(
    `    on ${accountId} (${acct?.name ?? "?"}) — new balance ${newBalance.toFixed(2)}`,
  );
  console.log(`    id: ${txId}`);
  console.log("");
}

async function cmdDelete(sb: SupabaseClient, txId: string) {
  const { error } = await sb.from("transactions").delete().eq("id", txId);
  if (error) throw error;
  console.log(`  ✓ deleted ${txId}`);
}

// set-balance <account-id> <amount> — force-set an account's current balance
// without creating a transaction. Useful for reconciling against a real
// statement or correcting drift. Updates today's snapshot too.
async function cmdSetBalance(sb: SupabaseClient, args: ParsedArgs) {
  const acctId = args.positional[1];
  const amountRaw = args.positional[2];
  if (!acctId || !amountRaw) {
    console.error("usage: ./cli set-balance <account-id> <amount>");
    process.exit(1);
  }
  const balance = Math.abs(parseAmount(amountRaw));
  const { error: updErr } = await sb
    .from("accounts")
    .update({ balance })
    .eq("id", acctId);
  if (updErr) throw updErr;

  // Refresh today's snapshot with the new balance.
  const { data: allAccts } = await sb.from("accounts").select("id,balance");
  const balances: Record<string, number> = {};
  for (const a of allAccts ?? []) balances[a.id as string] = a.balance as number;
  const today = new Date().toISOString().slice(0, 10);
  await sb.from("snapshots").upsert({ date: today, balances });

  console.log(`  ✓ ${acctId} balance set to ${balance.toFixed(2)}`);
}

// create-account <id> <kind> <balance> "<name>" — create a new account from
// scratch. Useful when a real account exists at the bank but wasn't in any
// imported CSV (e.g. a savings sub-account).
async function cmdCreateAccount(sb: SupabaseClient, args: ParsedArgs) {
  const id = args.positional[1];
  const kind = args.positional[2];
  const balanceRaw = args.positional[3];
  const name = args.positional.slice(4).join(" ");
  if (!id || (kind !== "asset" && kind !== "debt") || !balanceRaw || !name) {
    console.error(
      'usage: ./cli create-account <id> <asset|debt> <balance> "<name>"',
    );
    process.exit(1);
  }
  const balance = Math.abs(parseAmount(balanceRaw));
  const { error } = await sb.from("accounts").insert({
    id,
    name,
    kind,
    balance,
    apr: 0,
    category: "Manually added",
    source: "manual",
  });
  if (error) throw error;
  console.log(`  ✓ created ${kind} account ${id} ("${name}") at ${balance.toFixed(2)}`);
}

// set-kind <account-id> <asset|debt> — flip an account's kind (e.g. when the
// import heuristic guessed wrong on a credit card).
async function cmdSetKind(sb: SupabaseClient, args: ParsedArgs) {
  const acctId = args.positional[1];
  const kind = args.positional[2];
  if (!acctId || (kind !== "asset" && kind !== "debt")) {
    console.error("usage: ./cli set-kind <account-id> <asset|debt>");
    process.exit(1);
  }
  const { error } = await sb
    .from("accounts")
    .update({ kind })
    .eq("id", acctId);
  if (error) throw error;
  console.log(`  ✓ ${acctId} kind set to ${kind}`);
}

// rename <account-id> <new-name> — change an account's display name.
// Useful when the seed-imported "Private Student Loan A" should read
// "Sallie Mae #0402" in your private deployment.
async function cmdRename(sb: SupabaseClient, args: ParsedArgs) {
  const acctId = args.positional[1];
  // Allow either: `./cli rename id "New Name"` (positional) or use the rest.
  const newName = args.positional.slice(2).join(" ");
  if (!acctId || !newName) {
    console.error('usage: ./cli rename <account-id> "<new name>"');
    process.exit(1);
  }
  const { error } = await sb
    .from("accounts")
    .update({ name: newName })
    .eq("id", acctId);
  if (error) throw error;
  console.log(`  ✓ ${acctId} renamed to "${newName}"`);
}

// pay <amount> <debt-account> [--from <asset-account>] [--desc "..."] [--date YYYY-MM-DD]
// Records a paydown on a debt. The amount is always treated as positive
// (sign doesn't matter — "pay 500" and "pay -500" both reduce debt by $500).
// With --from, also records the matching outflow on an asset account so the
// books stay balanced.
async function cmdPay(sb: SupabaseClient, args: ParsedArgs) {
  const amountRaw = args.positional[1];
  const acctId = args.positional[2];
  if (!amountRaw || !acctId) {
    console.error(
      'usage: ./cli pay <amount> <debt-account> [--from <asset>] [--desc "..."]',
    );
    process.exit(1);
  }
  const amount = Math.abs(parseAmount(amountRaw));
  const description = (args.flags.desc as string) || "Payment";
  const from = args.flags.from as string | undefined;
  const date = parseDate((args.flags.date as string) ?? "");

  const debtResult = await addTransaction(sb, {
    description,
    amount, // positive on a debt = paydown
    accountId: acctId,
    date,
    category: "Loan payment",
  });

  console.log("");
  console.log(`  ✓ paid ${fmtMoney(amount)} → ${acctId}`);
  console.log(`    new balance: ${debtResult.newBalance.toFixed(2)}`);

  if (from) {
    const fromResult = await addTransaction(sb, {
      description,
      amount: -amount, // negative on the asset = outflow
      accountId: from,
      date,
      category: "Loan payment",
    });
    console.log(`  ✓ withdrew ${fmtMoney(-amount)} from ${from}`);
    console.log(`    new balance: ${fromResult.newBalance.toFixed(2)}`);
  }
  console.log("");
}

// deposit <amount> <asset-account> [--desc "..."] [--date YYYY-MM-DD]
// Records an inflow to an asset (paycheck, refund, gift, etc).
async function cmdDeposit(sb: SupabaseClient, args: ParsedArgs) {
  const amountRaw = args.positional[1];
  const acctId = args.positional[2];
  if (!amountRaw || !acctId) {
    console.error(
      'usage: ./cli deposit <amount> <asset-account> [--desc "..."]',
    );
    process.exit(1);
  }
  const amount = Math.abs(parseAmount(amountRaw));
  const description = (args.flags.desc as string) || "Deposit";
  const date = parseDate((args.flags.date as string) ?? "");

  const result = await addTransaction(sb, {
    description,
    amount, // positive on asset = inflow
    accountId: acctId,
    date,
    category: (args.flags.category as string) || "Income",
  });

  console.log("");
  console.log(`  ✓ deposited ${fmtMoney(amount)} → ${acctId}`);
  console.log(`    new balance: ${result.newBalance.toFixed(2)}`);
  console.log("");
}

function help() {
  console.log(`
nwt — net worth tracker CLI

  ./cli add <description> <amount> [flags]
      add a transaction. amount is signed: -6.25 = outflow, +1670 = inflow.
      flags:
        --account <id>      account id (default: prompt)
        --date YYYY-MM-DD   (default: today)
        --category <name>   (optional)

  ./cli add
      interactive — prompts for each field.

  ./cli accounts
      list all account ids + current balances.

  ./cli list [N]
      show the last N transactions (default 10).

  ./cli pay <amount> <debt-account> [flags]
      pay down a debt. amount is treated as positive (sign-agnostic).
      flags:
        --from <asset-id>   also record matching outflow from this asset
        --desc "..."        (default: "Payment")
        --date YYYY-MM-DD   (default: today)

  ./cli deposit <amount> <asset-account> [flags]
      record an inflow (paycheck, refund, gift).
      flags:
        --desc "..."        (default: "Deposit")
        --date YYYY-MM-DD   (default: today)
        --category <name>   (default: "Income")

  ./cli set-balance <account-id> <amount>
      force-set an account's balance (no transaction created). Useful for
      reconciling against a real statement.

  ./cli rename <account-id> "<new name>"
      change an account's display name (e.g. demo-private-a → "Sallie Mae #0402").

  ./cli delete <tx-id>
      remove a transaction by id.

  ./cli help

examples:
  ./cli add "Starbucks" -6.25 --account adv-safebalance
  ./cli add "Paycheck" +1670 --account adv-safebalance --date 2026-05-22
  ./cli pay 500 demo-private-a --from csv_adv-safebalance-banking
  ./cli deposit 1670 csv_adv-safebalance-banking --desc "Biamp paycheck"
  ./cli list 25
`);
}

// ---------- entry ----------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args.positional[0];

  if (!cmd || cmd === "help" || cmd === "-h" || cmd === "--help") {
    help();
    return;
  }

  const sb = client();

  try {
    switch (cmd) {
      case "add":
        await cmdAdd(sb, args);
        break;
      case "accounts":
        await cmdAccounts(sb);
        break;
      case "list": {
        const n = Number(args.positional[1] ?? "10") || 10;
        await cmdList(sb, n);
        break;
      }
      case "pay":
        await cmdPay(sb, args);
        break;
      case "deposit":
        await cmdDeposit(sb, args);
        break;
      case "set-balance":
        await cmdSetBalance(sb, args);
        break;
      case "set-kind":
        await cmdSetKind(sb, args);
        break;
      case "create-account":
        await cmdCreateAccount(sb, args);
        break;
      case "rename":
        await cmdRename(sb, args);
        break;
      case "delete":
      case "rm": {
        const id = args.positional[1];
        if (!id) {
          console.error("delete: missing tx id");
          process.exit(1);
        }
        await cmdDelete(sb, id);
        break;
      }
      default:
        console.error(`unknown command: "${cmd}"`);
        help();
        process.exit(1);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`error: ${msg}`);
    process.exit(1);
  }
}

main();
