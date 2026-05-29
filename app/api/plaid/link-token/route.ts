import { NextResponse } from "next/server";
import {
  plaidClient,
  PLAID_COUNTRY_CODES,
  PLAID_PRODUCTS,
} from "@/lib/plaid";

export const dynamic = "force-dynamic";

// Creates a short-lived link token that the client uses to open Plaid Link.
export async function POST() {
  try {
    const r = await plaidClient.linkTokenCreate({
      user: { client_user_id: "primary-user" },
      client_name: "Net Worth",
      products: PLAID_PRODUCTS,
      country_codes: PLAID_COUNTRY_CODES,
      language: "en",
    });
    return NextResponse.json({ link_token: r.data.link_token });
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
