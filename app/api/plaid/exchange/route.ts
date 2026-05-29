import { NextResponse } from "next/server";
import { plaidClient } from "@/lib/plaid";
import {
  readVault,
  setAccessToken,
  writeVault,
} from "@/lib/store";
import type { Account, PlaidItem } from "@/lib/types";

export const dynamic = "force-dynamic";

// Body: { public_token, metadata: { institution: { name, institution_id }, accounts: [...] } }
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const publicToken: string = body.public_token;
    const institution = body.metadata?.institution ?? {};
    if (!publicToken) {
      return NextResponse.json(
        { error: "missing public_token" },
        { status: 400 },
      );
    }

    // Swap the short-lived public token for a long-lived access token.
    const exchange = await plaidClient.itemPublicTokenExchange({
      public_token: publicToken,
    });
    const accessToken = exchange.data.access_token;
    const itemId = exchange.data.item_id;

    // Store the access token in the gitignored secrets file.
    await setAccessToken(itemId, accessToken);

    // Pull the live accounts list so we can register them in the vault.
    const accountsResp = await plaidClient.accountsGet({
      access_token: accessToken,
    });

    const vault = await readVault();
    const newAccounts: Account[] = [];

    for (const a of accountsResp.data.accounts) {
      // Plaid types: depository=asset, credit/loan=debt
      const isDebt = a.type === "credit" || a.type === "loan";
      const currentBalance =
        a.balances.current ?? a.balances.available ?? 0;
      const balance = isDebt
        ? Math.abs(currentBalance)
        : currentBalance;

      const accountId = `plaid_${a.account_id}`;
      // Don't double-add if a previous link to this same account exists
      if (vault.accounts.find((x) => x.id === accountId)) continue;

      newAccounts.push({
        id: accountId,
        name: a.name + (a.mask ? ` ····${a.mask}` : ""),
        kind: isDebt ? "debt" : "asset",
        balance,
        apr: 0, // Plaid doesn't reliably expose APR; user can edit.
        category: prettyAccountType(a.type, a.subtype),
        source: "plaid",
        plaidItemId: itemId,
        plaidAccountId: a.account_id,
        institution: institution.name ?? "Unknown",
        lastSyncedAt: new Date().toISOString(),
      });
    }

    const item: PlaidItem = {
      itemId,
      institutionId: institution.institution_id,
      institutionName: institution.name ?? "Unknown",
      accountIds: newAccounts.map((a) => a.id),
      linkedAt: new Date().toISOString(),
    };

    vault.items = [...vault.items.filter((i) => i.itemId !== itemId), item];
    vault.accounts = [...vault.accounts, ...newAccounts];
    await writeVault(vault);

    return NextResponse.json({ ok: true, item, addedAccounts: newAccounts.length });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: errorMessage(err) },
      { status: 500 },
    );
  }
}

function prettyAccountType(type?: string | null, subtype?: string | null) {
  if (!type) return undefined;
  if (subtype) return `${type} · ${subtype}`;
  return type;
}

function errorMessage(e: unknown): string {
  if (typeof e === "object" && e && "message" in e) {
    return String((e as { message: unknown }).message);
  }
  return "unknown error";
}
