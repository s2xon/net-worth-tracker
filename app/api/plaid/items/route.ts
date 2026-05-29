import { NextResponse } from "next/server";
import { readVault } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const vault = await readVault();
  return NextResponse.json({ items: vault.items });
}
