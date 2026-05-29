"use client";

import type { Account } from "@/lib/types";
import { money, money4 } from "@/lib/format";

// Live debt panel: total balance + monthly interest at top, per-loan rows with
// progress bar. Balances and monthly interest tick in real time because the
// `accounts` array is the post-accrual display vault from useVault.
export function LoansPanel({ accounts }: { accounts: Account[] }) {
  const debts = accounts.filter((a) => a.kind === "debt");
  const enriched = debts.map((d) => ({
    ...d,
    monthly: (d.balance * d.apr) / 12,
  }));
  const totalBalance = enriched.reduce((s, d) => s + d.balance, 0);
  const totalMonthly = enriched.reduce((s, d) => s + d.monthly, 0);
  const maxBal = Math.max(1, ...enriched.map((d) => d.balance));

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
        <span className="text-[10px] font-bold tracking-[0.18em] uppercase text-white/60">
          Loans &amp; Interest
        </span>
        <span className="text-[10px] text-white/50 bg-white/[0.06] rounded-full mono px-1.5 py-0.5">
          {enriched.length}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-px bg-white/[0.05] mx-2.5 mb-2.5 rounded-lg overflow-hidden">
        <Total label="Total balance" value={-totalBalance} live={true} />
        <Total label="Monthly interest" value={-totalMonthly} live={true} />
      </div>

      <div className="px-2.5 pb-3 flex flex-col gap-2.5">
        {enriched.map((d) => {
          const pct = (d.balance / maxBal) * 100;
          return (
            <div key={d.id} className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs leading-none">🎓</span>
                <span className="text-[11px] font-medium text-white/90 flex-1 min-w-0 truncate">
                  {d.name}
                </span>
                {d.rateType && (
                  <span
                    className="text-[8px] tracking-wider uppercase px-1 py-px rounded font-semibold"
                    style={{
                      color: d.rateType === "variable" ? "#fbbf24" : "#94a3b8",
                      background:
                        d.rateType === "variable"
                          ? "rgba(251,191,36,0.1)"
                          : "rgba(148,163,184,0.1)",
                    }}
                  >
                    {d.rateType === "variable" ? "var" : "fix"}
                  </span>
                )}
                <span className="mono text-[10px] text-white/45">
                  {(d.apr * 100).toFixed(2)}% APR
                </span>
              </div>
              <div className="h-[3px] bg-white/[0.06] rounded-sm overflow-hidden">
                <div
                  className="h-full rounded-sm opacity-70"
                  style={{
                    width: `${pct}%`,
                    background: "#ef4444",
                    transition: "width 1s linear",
                  }}
                />
              </div>
              <div className="flex justify-between">
                <span className="mono text-[10px] text-white/65 font-medium">
                  {money4(d.balance)}
                </span>
                <span className="mono text-[10px] font-semibold text-neg">
                  −{money4(d.monthly)}/mo
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Total({
  label,
  value,
  live,
}: {
  label: string;
  value: number;
  live: boolean;
}) {
  return (
    <div className="bg-black/20 px-2.5 py-2 flex flex-col gap-0.5">
      <div className="text-[9px] tracking-[0.12em] text-white/40 font-semibold uppercase">
        {label}
      </div>
      <div className="mono text-[13px] font-semibold text-neg">
        {live ? money4(value) : money(value)}
      </div>
    </div>
  );
}
