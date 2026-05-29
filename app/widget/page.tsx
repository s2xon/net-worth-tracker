"use client";

import { useEffect, useMemo, useState } from "react";
import { NetWorthChart, type ChartPoint } from "@/components/NetWorthChart";
import { bucketSeries } from "@/lib/buckets";
import { money } from "@/lib/format";
import { monthlyInterest, netWorth, totalDebt } from "@/lib/useVault";
import { usePublicVault } from "@/lib/usePublicVault";
import type { Vault } from "@/lib/types";

// Fallback when there are no transactions to bucket: reverse-compound the
// current debt balances N months backward and plot the resulting net-worth
// curve. Loans at 14-16% APR produce a visible slope; lets the widget show
// a meaningful line on a DB that only has accounts seeded.
function syntheticMonthlySeries(
  vault: Vault,
  months = 12,
): ChartPoint[] {
  if (vault.accounts.length === 0) return [];
  const today = new Date();
  const out: ChartPoint[] = [];
  for (let back = months - 1; back >= 0; back--) {
    const d = new Date(today.getFullYear(), today.getMonth() - back, 1);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString(undefined, {
      month: "short",
      year: "2-digit",
    });
    let nw = 0;
    for (const a of vault.accounts) {
      // Reverse compound: balance(today) = balance(t) * (1 + apr/12)^back
      // → balance(t) = balance(today) / (1 + apr/12)^back
      const factor = a.apr > 0 ? Math.pow(1 + a.apr / 12, -back) : 1;
      const past = a.balance * factor;
      nw += a.kind === "asset" ? past : -past;
    }
    out.push({ key, label, value: nw, change: 0, count: 0, preview: [] });
  }
  return out;
}

// OBS browser-source widget. Compact box (default 480×280) with headline net
// worth + sparkline + two sub-stats. Transparent body so OBS composites it
// over the stream. Drop ?card=0 to remove the rounded glass panel and keep
// just the text + sparkline floating.
//
// Recommended OBS browser source: 480 × 280 (matches default container).
// Override container size: ?w=640&h=360 (also resize the OBS source).
export default function WidgetPage() {
  const { vault, base, hydrated } = usePublicVault();
  const [showCard, setShowCard] = useState(true);
  const [size, setSize] = useState({ w: 480, h: 280 });

  useEffect(() => {
    document.documentElement.classList.add("widget");
    document.body.classList.add("widget");
    const params = new URLSearchParams(window.location.search);
    if (params.get("card") === "0") setShowCard(false);
    const w = Number(params.get("w"));
    const h = Number(params.get("h"));
    if (Number.isFinite(w) && Number.isFinite(h) && w > 100 && h > 100) {
      setSize({ w, h });
    }
    return () => {
      document.documentElement.classList.remove("widget");
      document.body.classList.remove("widget");
    };
  }, []);

  const nw = useMemo(() => netWorth(vault), [vault]);
  const debt = useMemo(() => totalDebt(vault), [vault]);
  const mi = useMemo(() => monthlyInterest(vault), [vault]);

  const baseNw = useMemo(
    () =>
      base
        ? base.accounts.reduce(
            (s, a) => s + (a.kind === "asset" ? a.balance : -a.balance),
            0,
          )
        : 0,
    [base],
  );

  // Compact sparkline series — last 12 monthly buckets if there are
  // transactions, otherwise a reverse-compounded debt curve as fallback.
  const series = useMemo<ChartPoint[]>(() => {
    if (!base) return [];
    if (base.transactions.length === 0) {
      return syntheticMonthlySeries(base, 12);
    }
    const buckets = bucketSeries(base.transactions, baseNw, "month").slice(-12);
    return buckets.map((b) => ({
      key: b.key,
      label: b.label,
      value: b.value,
      change: b.change,
      count: b.transactions.length,
      preview: [],
    }));
  }, [base, baseNw]);

  const currentColor = nw >= 0 ? "#4ade80" : "#ef4444";

  const cardStyle: React.CSSProperties = showCard
    ? {
        background: "rgba(11,13,16,0.55)",
        border: "1px solid rgba(255,255,255,0.08)",
        boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
        backdropFilter: "blur(10px) saturate(140%)",
        WebkitBackdropFilter: "blur(10px) saturate(140%)",
      }
    : {};

  return (
    <div
      className="rounded-2xl flex flex-col p-4 gap-1.5 overflow-hidden"
      style={{
        width: size.w,
        height: size.h,
        ...cardStyle,
      }}
    >
      {/* Eyebrow */}
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[9px] tracking-[0.22em] text-white/60 font-semibold">
          <span
            className="w-1.5 h-1.5 rounded-full animate-pulseDot"
            style={{ background: "#7c9cff", boxShadow: "0 0 6px #7c9cff" }}
          />
          NET WORTH · LIVE
        </span>
        <span className="mono text-[9px] text-white/40">
          {hydrated
            ? new Date().toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })
            : ""}
        </span>
      </div>

      {/* Headline number */}
      <div
        className="mono font-medium leading-none tracking-[-0.02em]"
        style={{
          color: currentColor,
          fontSize: "clamp(32px, 8vw, 56px)",
          textShadow: "0 4px 24px rgba(0,0,0,0.6)",
        }}
      >
        {nw < 0 ? "−" : ""}${Math.abs(nw).toLocaleString(undefined, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}
      </div>

      {/* Sub-stats row */}
      <div className="flex justify-between text-[10px] text-white/60">
        <span>
          Debt{" "}
          <span className="mono text-neg font-semibold">
            −{money(debt)}
          </span>
        </span>
        <span>
          Interest{" "}
          <span className="mono text-neg font-semibold">
            −{money(mi)}/mo
          </span>
        </span>
      </div>

      {/* Sparkline — fills remaining height, no axes, no grid */}
      <div className="flex-1 min-h-0 -mx-4 -mb-4">
        <NetWorthChart
          series={series}
          showGrid={false}
          yRange="auto"
          compact
        />
      </div>
    </div>
  );
}
