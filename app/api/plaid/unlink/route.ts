import { NextResponse } from "next/server";
import { plaidClient } from "@/lib/plaid";
import {
  deleteAccessToken,
  getAccessToken,
  readVault,
  writeVault,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { itemId } = (await req.json()) as { itemId: string };
    if (!itemId) {
      return NextResponse.json({ error: "missing itemId" }, { status: 400 });
    }

    const accessToken = await getAccessToken(itemId);
    if (accessToken) {
      try {
        await plaidClient.itemRemove({ access_token: accessToken });
      } catch {
        // If Plaid rejects (e.g. token already revoked), keep going.
      }
    }
    await deleteAccessToken(itemId);

    const vault = await readVault();
    const item = vault.items.find((i) => i.itemId === itemId);
    const accountIds = new Set(item?.accountIds ?? []);
    vault.items = vault.items.filter((i) => i.itemId !== itemId);
    vault.accounts = vault.accounts.filter((a) => !accountIds.has(a.id));
    vault.transactions = vault.transactions.filter(
      (t) => !accountIds.has(t.accountId),
    );
    await writeVault(vault);

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: errorMessage(err) },
      { status: 500 },
    );
  }
}

function errorMessage(e: unknown): string {
  if (typeof e === "object" && e && "message" in e) {
    return String((e as { message: unknown }).message);
  }
  return "unknown error";
}
