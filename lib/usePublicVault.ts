"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Vault } from "./types";
import type { PublicVault } from "./public";

// Read-only client hook for the PUBLIC dashboard + OBS widget. Fetches the
// sanitized /api/public payload (balances + transactions with merchant names,
// but no account masks, no Plaid IDs, no tokens, no third-party names) and
// ticks debt interest on the client the same way useVault does. It can never
// write or see private data.

// Continuous compounding for debt APRs. Pure: only affects the displayed value.
function accrueDisplay(vault: Vault, now: Date): Vault {
  const last = new Date(vault.lastAccruedAt);
  const ms = now.getTime() - last.getTime();
  if (ms <= 0) return vault;
  const days = ms / (1000 * 60 * 60 * 24);
  const accounts = vault.accounts.map((a) => {
    if (a.apr === 0) return a;
    return { ...a, balance: a.balance * Math.pow(1 + a.apr / 365, days) };
  });
  return { ...vault, accounts };
}

// Widen the sanitized payload into the Vault shape the display components
// expect. There are no Plaid items on the public side, so items is always [].
function toVault(p: PublicVault): Vault {
  return {
    accounts: p.accounts.map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      balance: a.balance,
      apr: a.apr,
      category: a.category,
      rateType: a.rateType,
      source: "manual",
    })),
    transactions: p.transactions.map((t) => ({
      id: t.id,
      date: t.date,
      accountId: t.accountId,
      amount: t.amount,
      description: t.description,
      category: t.category,
      source: "manual",
    })),
    snapshots: p.snapshots,
    items: [],
    lastAccruedAt: p.lastAccruedAt,
  };
}

export function usePublicVault() {
  const [base, setBase] = useState<Vault | null>(null);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/public", { cache: "no-store" });
    const p = (await r.json()) as PublicVault;
    setBase(toVault(p));
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [refresh]);

  const vault = useMemo<Vault>(() => {
    if (!base) return EMPTY;
    return accrueDisplay(base, new Date());
  }, [base, tick]);

  return { vault, base, hydrated: base !== null, refresh };
}

const EMPTY: Vault = {
  accounts: [],
  snapshots: [],
  transactions: [],
  items: [],
  lastAccruedAt: new Date().toISOString(),
};
