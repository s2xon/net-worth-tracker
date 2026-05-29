"use client";

import { useMemo } from "react";
import type { Transaction } from "@/lib/types";
import { CATEGORY_META } from "@/lib/seed";
import { bucketKeyForTx } from "@/lib/buckets";
import { money, monthLabel, shortDate } from "@/lib/format";

import type { BucketSize } from "@/lib/buckets";

type Props = {
  txs: Transaction[];
  hoveredBucketKey: string | null;
  onHoverTx: (id: string | null) => void;
  bucketSize: BucketSize;
};

export function TransactionsPanel({
  txs,
  hoveredBucketKey,
  onHoverTx,
  bucketSize,
}: Props) {
  // Only render the 10 most recent transactions in the panel. With 4k+ imports
  // the full list freezes the side rail; the chart shows the full picture.
  const VISIBLE_TX_LIMIT = 10;

  const groups = useMemo(() => {
    const visible = [...txs]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, VISIBLE_TX_LIMIT);
    const byMonth = new Map<string, Transaction[]>();
    for (const tx of visible) {
      const key = tx.date.slice(0, 7);
      if (!byMonth.has(key)) byMonth.set(key, []);
      byMonth.get(key)!.push(tx);
    }
    return Array.from(byMonth.entries()).map(([k, items]) => ({
      key: k,
      label: monthLabel(k),
      items,
      total: items.reduce((s, t) => s + t.amount, 0),
    }));
  }, [txs]);

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
        <span className="text-[10px] font-bold tracking-[0.18em] uppercase text-white/60">
          Recent transactions
        </span>
        <span className="text-[10px] text-white/50 bg-white/[0.06] rounded-full mono px-1.5 py-0.5">
          {txs.length > 10 ? `10 / ${txs.length}` : txs.length}
        </span>
      </div>
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-1.5 pb-1.5">
        {txs.length === 0 && (
          <div className="text-xs text-dim text-center px-3 py-10 border border-dashed border-white/10 rounded-lg mx-2 my-4">
            No transactions yet.
            <br />
            Import a Copilot CSV at{" "}
            <a href="/import" className="text-accent underline">
              /import
            </a>
            .
          </div>
        )}
        {groups.map((g) => (
          <div key={g.key}>
            <div
              className="flex justify-between items-baseline px-2.5 pt-2.5 pb-1 text-[9px] tracking-[0.14em] text-white/40 font-semibold uppercase sticky top-0 z-10"
              style={{
                background:
                  "linear-gradient(180deg, rgba(15,17,22,0.85), rgba(15,17,22,0.5))",
                backdropFilter: "blur(8px)",
              }}
            >
              <span>{g.label}</span>
              <span
                className="mono text-[10px]"
                style={{ color: g.total >= 0 ? "#4ade80" : "#ef4444" }}
              >
                {g.total >= 0 ? "+" : ""}
                {money(g.total)}
              </span>
            </div>
            {g.items.map((tx) => {
              const inHoveredBucket =
                !!hoveredBucketKey &&
                bucketKeyForTx(tx, bucketSize) === hoveredBucketKey;
              return (
                <TxRow
                  key={tx.id}
                  tx={tx}
                  active={inHoveredBucket}
                  onEnter={() => onHoverTx(tx.id)}
                  onLeave={() => onHoverTx(null)}
                />
              );
            })}
          </div>
        ))}
        <div className="h-10" />
      </div>
    </div>
  );
}

function TxRow({
  tx,
  active,
  onEnter,
  onLeave,
}: {
  tx: Transaction;
  active: boolean;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const isPos = tx.amount >= 0;
  const meta = CATEGORY_META[tx.category ?? "Other"] ?? CATEGORY_META.Other;
  const accentColor = isPos ? "#4ade80" : "#ef4444";
  return (
    <div
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      className="flex items-center gap-2 px-2 py-1.5 rounded-lg my-px transition-colors"
      style={{
        background: active ? "rgba(255,255,255,0.06)" : "transparent",
        borderLeft: `2px solid ${active ? accentColor : "transparent"}`,
      }}
    >
      <div className="text-sm w-4 text-center shrink-0">{meta.emoji}</div>
      <div className="flex flex-col min-w-0 flex-1 gap-px">
        <div className="text-xs font-medium text-white/90 truncate leading-tight">
          {tx.description || "—"}
        </div>
        <div className="flex items-center gap-1 text-[10px] text-white/40 leading-tight">
          <span className="font-bold" style={{ color: meta.color }}>
            {tx.category ?? "Other"}
          </span>
          <span className="opacity-40">·</span>
          <span>{shortDate(tx.date)}</span>
        </div>
      </div>
      <div
        className="mono text-xs font-semibold whitespace-nowrap"
        style={{ color: accentColor }}
      >
        {isPos ? "+" : ""}
        {money(tx.amount)}
      </div>
    </div>
  );
}
