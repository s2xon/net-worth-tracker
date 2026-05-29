"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Account, Transaction, Vault } from "./types";

// Continuous compounding for debt APRs at any time scale.
// Pure function: doesn't mutate the server state, only the displayed value.
function accrueDisplay(vault: Vault, now: Date): Vault {
  const last = new Date(vault.lastAccruedAt);
  const ms = now.getTime() - last.getTime();
  if (ms <= 0) return vault;
  const days = ms / (1000 * 60 * 60 * 24);
  const accounts = vault.accounts.map((a) => {
    if (a.apr === 0) return a;
    const factor = Math.pow(1 + a.apr / 365, days);
    return { ...a, balance: a.balance * factor };
  });
  return { ...vault, accounts };
}

export function netWorth(vault: Vault): number {
  return vault.accounts.reduce(
    (sum, a) => sum + (a.kind === "asset" ? a.balance : -a.balance),
    0,
  );
}

export function totalDebt(vault: Vault): number {
  return vault.accounts
    .filter((a) => a.kind === "debt")
    .reduce((sum, a) => sum + a.balance, 0);
}

export function totalAssets(vault: Vault): number {
  return vault.accounts
    .filter((a) => a.kind === "asset")
    .reduce((sum, a) => sum + a.balance, 0);
}

// Annualized monthly interest across all debt accounts.
export function monthlyInterest(vault: Vault): number {
  return vault.accounts
    .filter((a) => a.kind === "debt")
    .reduce((sum, a) => sum + (a.balance * a.apr) / 12, 0);
}

export function netWorthSeries(vault: Vault) {
  return vault.snapshots
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => {
      const value = vault.accounts.reduce((sum, a) => {
        const bal = s.balances[a.id] ?? a.balance;
        return sum + (a.kind === "asset" ? bal : -bal);
      }, 0);
      return { date: s.date, value };
    });
}

async function fetchVault(): Promise<Vault> {
  const r = await fetch("/api/data", { cache: "no-store" });
  return r.json();
}

async function pushVault(v: Vault): Promise<void> {
  await fetch("/api/data", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(v),
  });
}

export function useVault() {
  const [base, setBase] = useState<Vault | null>(null);
  // tick counter fires every second; included in the vault memo deps so the
  // accrual formula re-evaluates each tick.
  const [tick, setTick] = useState(0);
  const baseRef = useRef<Vault | null>(null);

  const refresh = useCallback(async () => {
    const v = await fetchVault();
    baseRef.current = v;
    setBase(v);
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

  const mutate = useCallback(async (mut: (v: Vault) => Vault) => {
    const current = baseRef.current;
    if (!current) return;
    const next = mut(current);
    baseRef.current = next;
    setBase(next);
    await pushVault(next);
  }, []);

  const addTransaction = useCallback(
    async (tx: Omit<Transaction, "id" | "source">) => {
      const id = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await mutate((v) => {
        const accounts = v.accounts.map((a) => {
          if (a.id !== tx.accountId) return a;
          const delta = a.kind === "asset" ? tx.amount : -tx.amount;
          return { ...a, balance: Math.max(0, a.balance + delta) };
        });
        return {
          ...v,
          accounts,
          transactions: [
            { ...tx, id, source: "manual" as const },
            ...v.transactions,
          ].slice(0, 1000),
        };
      });
    },
    [mutate],
  );

  const editAccount = useCallback(
    async (id: string, patch: Partial<Account>) => {
      await mutate((v) => ({
        ...v,
        accounts: v.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      }));
    },
    [mutate],
  );

  return {
    vault,
    base,
    hydrated: base !== null,
    refresh,
    addTransaction,
    editAccount,
  };
}

const EMPTY: Vault = {
  accounts: [],
  snapshots: [],
  transactions: [],
  items: [],
  lastAccruedAt: new Date().toISOString(),
};
