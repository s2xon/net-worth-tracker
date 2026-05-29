"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LoansPanel } from "@/components/LoansPanel";
import {
  NetWorthChart,
  type ChartPoint,
  type YRangeMode,
} from "@/components/NetWorthChart";
import { TransactionsPanel } from "@/components/TransactionsPanel";
import { bucketKeyForTx, bucketSeries, type BucketSize } from "@/lib/buckets";
import { money } from "@/lib/format";
import { monthlyInterest, netWorth, totalDebt } from "@/lib/useVault";
import { usePublicVault } from "@/lib/usePublicVault";

export default function Page() {
  // Public, read-only: sourced from the sanitized /api/public endpoint.
  const { vault, base, hydrated } = usePublicVault();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [bucketSize, setBucketSize] = useState<BucketSize>("month");
  const [yRange, setYRange] = useState<YRangeMode>("auto");
  // Time-axis window: viewStart is the index of the first visible bucket
  // in allSeries; viewLength is how many buckets show. Default = last 12
  // for monthly, last 52 for weekly, last 365 for daily.
  const [viewStart, setViewStart] = useState(0);
  const [viewLength, setViewLength] = useState(12);

  // Block browser-level pinch-zoom across the whole dashboard. Without this,
  // a ctrl+wheel anywhere on the page (which is what a trackpad pinch fires)
  // zooms the entire page.
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) e.preventDefault();
    };
    document.addEventListener("wheel", onWheel, { passive: false });
    return () => document.removeEventListener("wheel", onWheel);
  }, []);

  // Click-drag pan state. The mousedown handler on the chart wrapper sets
  // panRef; document-level handlers (added in an effect below, once allSeries
  // exists) actually pan so the drag survives the cursor leaving the chart.
  const panRef = useRef<{
    startX: number;
    startViewStart: number;
    chartWidth: number;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const nw = useMemo(() => netWorth(vault), [vault]);
  const debt = useMemo(() => totalDebt(vault), [vault]);
  const monthlyInt = useMemo(() => monthlyInterest(vault), [vault]);

  // Anchor the chart to `base` (pre-tick) net worth so the SVG isn't
  // recomputed every second — at ~$0.0002/sec the line moves sub-pixel
  // and the constant rerender just creates lag. The live tick lives in
  // the loans panel and headline; the chart updates on imports / resets.
  const baseNw = useMemo(
    () => (base ? base.accounts.reduce(
      (s, a) => s + (a.kind === "asset" ? a.balance : -a.balance), 0,
    ) : 0),
    [base],
  );

  const allSeries = useMemo<ChartPoint[]>(() => {
    if (!base) return [];
    const buckets = bucketSeries(base.transactions, baseNw, bucketSize);
    return buckets.map((b) => ({
      key: b.key,
      label: b.label,
      value: b.value,
      change: b.change,
      count: b.transactions.length,
      preview: b.transactions
        .slice(0, 3)
        .map((t) => ({ description: t.description, amount: t.amount })),
    }));
  }, [base, baseNw, bucketSize]);

  // "1 year to today" default — width depends on bucket size.
  const defaultViewLength = useMemo(() => {
    if (bucketSize === "month") return 12;
    if (bucketSize === "week") return 52;
    return 365;
  }, [bucketSize]);

  // Re-anchor the window to the right edge whenever the data or bucket size
  // changes (e.g. after import, or after switching month→week).
  const lastTotalRef = useRef({ total: -1, size: bucketSize });
  useEffect(() => {
    if (allSeries.length === 0) return;
    const total = allSeries.length;
    if (
      total !== lastTotalRef.current.total ||
      bucketSize !== lastTotalRef.current.size
    ) {
      const len = Math.min(defaultViewLength, total);
      setViewLength(len);
      setViewStart(total - len);
      lastTotalRef.current = { total, size: bucketSize };
    }
  }, [allSeries.length, bucketSize, defaultViewLength]);

  const series = useMemo<ChartPoint[]>(() => {
    if (allSeries.length === 0) return allSeries;
    const len = Math.max(2, Math.min(viewLength, allSeries.length));
    const start = Math.max(0, Math.min(viewStart, allSeries.length - len));
    return allSeries.slice(start, start + len);
  }, [allSeries, viewStart, viewLength]);

  // Pan effect — needs allSeries.length so it lives after the memo above.
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const p = panRef.current;
      if (!p) return;
      const dx = e.clientX - p.startX;
      if (!isPanning && Math.abs(dx) < 4) return;
      if (!isPanning) setIsPanning(true);
      const total = allSeries.length;
      if (total === 0) return;
      const bucketWidth = p.chartWidth / Math.max(1, viewLength);
      const bucketDelta = -dx / bucketWidth;
      const maxStart = Math.max(0, total - viewLength);
      const next = Math.round(p.startViewStart + bucketDelta);
      setViewStart(Math.max(0, Math.min(maxStart, next)));
    };
    const onUp = () => {
      panRef.current = null;
      if (isPanning) setIsPanning(false);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [allSeries.length, viewLength, isPanning]);

  const canResetView =
    allSeries.length > 0 &&
    (viewStart + viewLength !== allSeries.length ||
      viewLength !== Math.min(defaultViewLength, allSeries.length));

  const resetView = () => {
    const total = allSeries.length;
    const len = Math.min(defaultViewLength, total);
    setViewLength(len);
    setViewStart(total - len);
  };

  const onHoverTx = (txId: string | null) => {
    if (!txId || !base) {
      setHoveredKey(null);
      return;
    }
    const tx = base.transactions.find((t) => t.id === txId);
    if (!tx) {
      setHoveredKey(null);
      return;
    }
    setHoveredKey(bucketKeyForTx(tx, bucketSize));
  };

  const currentColor = nw >= 0 ? "#4ade80" : "#ef4444";
  const txCount = base?.transactions.length ?? 0;
  const lastDelta = base?.transactions[0]?.amount ?? 0;
  const periodChange = nw - (series[0]?.value ?? nw);
  const periodPct =
    series.length > 1 && series[0].value !== 0
      ? (periodChange / Math.abs(series[0].value)) * 100
      : 0;

  return (
    <div className="relative h-screen w-screen overflow-hidden">
      {/* Full-bleed chart. Click-drag = pan X. Ctrl+wheel = pinch zoom. */}
      <div
        className="absolute inset-0"
        style={{ cursor: isPanning ? "grabbing" : "grab" }}
        onMouseDown={(e) => {
          if (allSeries.length === 0) return;
          const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
          panRef.current = {
            startX: e.clientX,
            startViewStart: viewStart,
            chartWidth: rect.width,
          };
        }}
        onWheel={(e) => {
          if (!e.ctrlKey) return;
          // Pinch — adjust viewLength around the right edge.
          e.preventDefault();
          setViewLength((L) => {
            const total = allSeries.length;
            if (total === 0) return L;
            const next = Math.round(L * Math.exp(e.deltaY * 0.01));
            return Math.max(2, Math.min(total, next));
          });
        }}
      >
        <NetWorthChart
          series={series}
          hoveredKey={isPanning ? null : hoveredKey}
          onHover={isPanning ? () => {} : setHoveredKey}
          yRange={yRange}
        />
      </div>

      {/* Top-right readout overlay.
          TODO: when net worth turns positive (post-debt, post-success scenario),
          the green chart line will live in the top half of the viewport and
          collide with this headline. Options when that lands:
            1. Drop a subtle glass card behind the headline (background blur)
            2. Slide headline to bottom-right when nw > 0
            3. Reserve top 30% of chart vertical space for the headline area
               (i.e. start chart innerH at 30% from top)
          Current text-shadow keeps it readable but the visual will still feel
          crowded. Revisit when the line first reaches the upper third. */}
      <div className="absolute top-10 right-12 z-10 max-w-[calc(100vw-360px)] text-right flex flex-col items-end pointer-events-none">
        <div className="flex items-center gap-2 text-[10px] tracking-[0.22em] text-white/50 font-semibold">
          <span
            className="w-1.5 h-1.5 rounded-full animate-pulseDot"
            style={{ background: "#7c9cff", boxShadow: "0 0 10px #7c9cff" }}
          />
          NET WORTH
        </div>
        <div
          className="mono mt-2.5 font-medium leading-none tracking-[-0.04em]"
          style={{
            color: currentColor,
            fontSize: "clamp(44px, 5.6vw, 84px)",
            textShadow: "0 4px 40px rgba(0,0,0,0.5)",
          }}
        >
          {nw < 0 ? "−" : ""}${Math.abs(nw).toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </div>
        <div className="flex items-center gap-5 mt-4 flex-wrap pointer-events-auto">
          <SubStat label="Last entry" value={lastDelta} mode="signed" />
          <Sep />
          <SubStat
            label="Total debt"
            value={-debt}
            mode="signed"
            extra={`−${money(monthlyInt)}/mo int`}
          />
          <Sep />
          <SubStat
            label="This period"
            value={periodChange}
            mode="signed"
            extra={`${periodPct >= 0 ? "+" : ""}${periodPct.toFixed(1)}%`}
          />
          <Sep />
          <SubStat label="Entries" value={txCount} mode="count" />
        </div>
      </div>

      {/* Left rail */}
      <aside className="absolute top-6 left-6 bottom-6 w-[272px] z-10 flex flex-col gap-3 pointer-events-auto">
        <div className="flex justify-between items-center gap-2 px-1">
          <div className="flex gap-2">
            {/* Admin actions (import/sync) live behind /login — intentionally
                not linked from the public dashboard. */}
            <a
              href="/widget"
              target="_blank"
              className="text-[10px] text-white/60 hover:text-white border border-white/10 rounded-md px-2 py-1 backdrop-blur"
            >
              OBS ↗
            </a>
          </div>
          <div className="flex gap-1.5 items-center">
            <Segmented
              value={bucketSize}
              options={["day", "week", "month"]}
              onChange={(v) => setBucketSize(v as BucketSize)}
            />
            <Segmented
              value={yRange}
              options={["auto", "goal"]}
              onChange={(v) => setYRange(v as YRangeMode)}
            />
            {canResetView && (
              <button
                onClick={resetView}
                className="text-[10px] text-white/55 hover:text-white border border-white/10 rounded-md px-2 py-1"
                title="Reset to last year"
              >
                ↺ 1y
              </button>
            )}
          </div>
        </div>
        <div
          className="flex-1 min-h-0 flex flex-col overflow-hidden rounded-xl border border-white/10"
          style={{
            background: "rgba(15,17,22,0.22)",
            backdropFilter: "blur(8px) saturate(130%)",
            WebkitBackdropFilter: "blur(8px) saturate(130%)",
            boxShadow: "0 20px 50px rgba(0,0,0,0.4)",
          }}
        >
          <TransactionsPanel
            txs={base?.transactions ?? []}
            hoveredBucketKey={hoveredKey}
            onHoverTx={onHoverTx}
            bucketSize={bucketSize}
          />
        </div>
        <div
          className="overflow-hidden rounded-xl border border-white/10"
          style={{
            background: "rgba(15,17,22,0.22)",
            backdropFilter: "blur(8px) saturate(130%)",
            WebkitBackdropFilter: "blur(8px) saturate(130%)",
            boxShadow: "0 20px 50px rgba(0,0,0,0.4)",
          }}
        >
          <LoansPanel accounts={vault.accounts} />
        </div>
      </aside>

      {!hydrated && (
        <div className="absolute inset-0 flex items-center justify-center text-dim text-sm">
          Loading vault…
        </div>
      )}
    </div>
  );
}

function SubStat({
  label,
  value,
  mode,
  extra,
}: {
  label: string;
  value: number;
  mode: "signed" | "count";
  extra?: string;
}) {
  const isMoney = mode === "signed";
  const color =
    isMoney && value !== 0
      ? value > 0
        ? "#4ade80"
        : "#ef4444"
      : "#f4f5f7";
  return (
    <div className="flex flex-col gap-0.5 items-end">
      <span className="text-[10px] tracking-[0.14em] text-white/45 font-medium uppercase">
        {label}
      </span>
      <span className="mono text-sm font-medium" style={{ color }}>
        {isMoney
          ? `${value >= 0 ? "+" : ""}${money(value)}`
          : value.toString()}
        {extra && (
          <span className="opacity-60 text-xs ml-1">{extra}</span>
        )}
      </span>
    </div>
  );
}

function Sep() {
  return <div className="w-px h-7 bg-white/10" />;
}

function Segmented({
  value,
  options,
  onChange,
}: {
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <div
      className="flex rounded-md border border-white/10 overflow-hidden"
      style={{ background: "rgba(0,0,0,0.2)" }}
    >
      {options.map((opt) => (
        <button
          key={opt}
          onClick={() => onChange(opt)}
          className="text-[10px] px-2 py-1 transition-colors"
          style={{
            background:
              value === opt ? "rgba(124,156,255,0.18)" : "transparent",
            color: value === opt ? "#fff" : "rgba(255,255,255,0.55)",
          }}
        >
          {opt}
        </button>
      ))}
    </div>
  );
}
