import { NextResponse } from "next/server";
import { readVault, writeVault } from "@/lib/store";
import { SEED } from "@/lib/seed";
import type { Vault } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const vault = await readVault();
  return NextResponse.json(vault);
}

export async function PUT(req: Request) {
  const body = (await req.json()) as Vault;
  if (!body || !Array.isArray(body.accounts)) {
    return NextResponse.json({ error: "invalid vault" }, { status: 400 });
  }
  await writeVault(body);
  return NextResponse.json({ ok: true });
}

// Wipe the vault back to seed. Used by the /import page's Reset button so the
// user can drop a fresh CSV after fixing parser bugs.
export async function DELETE() {
  await writeVault({
    ...SEED,
    lastAccruedAt: new Date().toISOString(),
  });
  return NextResponse.json({ ok: true });
}
