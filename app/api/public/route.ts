import { NextResponse } from "next/server";
import { readVault } from "@/lib/store";
import { toPublicVault } from "@/lib/public";

export const dynamic = "force-dynamic";

// PUBLIC, unauthenticated. Returns only the sanitized vault (no tokens, no
// Plaid IDs, no account-number fragments). This is the only data path the
// dashboard and OBS widget use when no one is logged in.
export async function GET() {
  const vault = await readVault();
  return NextResponse.json(toPublicVault(vault));
}
