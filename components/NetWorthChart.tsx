"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { money, moneyCompact } from "@/lib/format";

export type ChartPoint = {
  // Bucket anchor key (yyyy-mm-dd of week start / month start / day).
  key: string;
  // Display label, e.g. "May 25" or "May".
  label: string;
  // End-of-bucket net worth.
  value: number;
  // Net change inside this bucket.
  change: number;
  // Number of transactions in this bucket.
  count: number;
  // Top transactions to surface in the tooltip (already truncated to ~3).
  preview: { description: string; amount: number }[];
};

export type YRangeMode = "auto" | "goal";

type Props = {
  series: ChartPoint[];
  hoveredKey?: string | null;
  onHover?: (key: string | null) => void;
  showGrid?: boolean;
  smooth?: boolean;
  yRange?: YRangeMode;
  // Compact mode: tight padding for use in small widgets / OBS overlays.
  // Default padding is sized for the full-bleed dashboard where the top 220px
  // is reserved for the headline number; that wrecks small containers.
  compact?: boolean;
};

function smoothPath(p: { x: number; y: number }[]) {
  if (p.length < 2) return "";
  let d = `M ${p[0].x} ${p[0].y}`;
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[i - 1] ?? p[i];
    const p1 = p[i];
    const p2 = p[i + 1];
    const p3 = p[i + 2] ?? p2;
    const t = 0.18;
    const c1x = p1.x + (p2.x - p0.x) * t;
    const c1y = p1.y + (p2.y - p0.y) * t;
    const c2x = p2.x - (p3.x - p1.x) * t;
    const c2y = p2.y - (p3.y - p1.y) * t;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

function straightPath(p: { x: number; y: number }[]) {
  if (!p.length) return "";
  return "M " + p.map((q) => `${q.x} ${q.y}`).join(" L ");
}

export function NetWorthChart({
  series,
  hoveredKey,
  onHover,
  showGrid = true,
  smooth = true,
  yRange = "auto",
  compact = false,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  // Defaults sized for the full dashboard; compact mode starts smaller so the
  // initial paint doesn't overflow a small container before ResizeObserver
  // catches up.
  const [size, setSize] = useState(
    compact ? { w: 480, h: 160 } : { w: 1200, h: 720 },
  );

  useEffect(() => {
    if (!wrapRef.current) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const r = e.contentRect;
        // Lower floor in compact mode so the chart can fit a 480×140 widget.
        const minW = compact ? 40 : 320;
        const minH = compact ? 40 : 260;
        setSize({ w: Math.max(minW, r.width), h: Math.max(minH, r.height) });
      }
    });
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [compact]);

  // Full-bleed: leave 220px at the top for the headline overlay that lives
  // on the dashboard. Compact: tiny padding so the line fills the container.
  const padding = compact
    ? { top: 6, right: 8, bottom: 18, left: 8 }
    : { top: 220, right: 60, bottom: 56, left: 24 };
  const { w: W, h: H } = size;
  const innerW = W - padding.left - padding.right;
  const innerH = H - padding.top - padding.bottom;

  // Auto mode: fit Y to actual data range (with 18% padding) so monthly
  // variation actually fills the chart.
  // Goal mode: fixed -$1M to +$1M — long-arc trajectory; current variation
  // looks flat at that scale.
  const values = series.map((s) => s.value);
  let yMax: number, yMin: number;
  if (yRange === "goal") {
    yMax = 1_000_000;
    yMin = -1_000_000;
  } else if (values.length === 0) {
    yMax = 1;
    yMin = -1;
  } else {
    const max = Math.max(...values);
    const min = Math.min(...values);
    const r = Math.max(max - min, 1);
    // Tighter padding so Y-axis tick labels stay close to real data range.
    yMax = max + r * 0.08;
    yMin = min - r * 0.08;
  }
  const yRangeSpan = yMax - yMin;

  const xFor = (i: number) =>
    padding.left +
    (series.length <= 1 ? innerW / 2 : (i / (series.length - 1)) * innerW);
  const yFor = (v: number) => padding.top + ((yMax - v) / yRangeSpan) * innerH;

  const points = series.map((s, i) => ({
    x: xFor(i),
    y: yFor(s.value),
    s,
  }));
  const zeroY = yFor(0);

  const pathD = smooth ? smoothPath(points) : straightPath(points);
  const last = points[points.length - 1];
  const first = points[0];
  const areaD =
    last && first
      ? `${pathD} L ${last.x} ${zeroY} L ${first.x} ${zeroY} Z`
      : "";

  // 4-step tick scale fit to whatever range mode is active.
  const ticks = useMemo(() => {
    if (yRange === "goal") return [-1_000_000, -500_000, 0, 500_000, 1_000_000];
    const steps = 4;
    const arr: number[] = [];
    for (let i = 0; i <= steps; i++) arr.push(yMin + (yRangeSpan * i) / steps);
    return arr;
  }, [yMin, yRangeSpan, yRange]);

  // Cap visible x-axis labels — even after bucketing there can be many. Aim
  // for ~6–8 labels max so the bottom doesn't get crowded.
  const xLabelMarks = useMemo(() => {
    if (series.length <= 8) return series.map((_, i) => i);
    const stride = Math.ceil(series.length / 6);
    const idxs: number[] = [];
    for (let i = 0; i < series.length; i += stride) idxs.push(i);
    if (idxs[idxs.length - 1] !== series.length - 1) idxs.push(series.length - 1);
    return idxs;
  }, [series.length]);

  const hoveredIdx = points.findIndex((p) => p.s.key === hoveredKey);

  // Proximity check — only emit hover if the cursor is within ~24px AND close
  // enough vertically to the line. Otherwise clear the hover so the tooltip
  // disappears when the cursor isn't actually near a point.
  const PROX_X = 24;
  const PROX_Y = 60;
  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onHover || points.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best = -1;
    let bestDx = Infinity;
    for (let i = 0; i < points.length; i++) {
      const dx = Math.abs(points[i].x - x);
      if (dx < bestDx) {
        bestDx = dx;
        best = i;
      }
    }
    if (best < 0 || bestDx > PROX_X) {
      if (hoveredKey) onHover(null);
      return;
    }
    const dy = Math.abs(points[best].y - y);
    if (dy > PROX_Y) {
      if (hoveredKey) onHover(null);
      return;
    }
    onHover(points[best].s.key);
  };

  return (
    <div ref={wrapRef} className="relative w-full h-full">
      {series.length > 0 && (
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="block overflow-visible"
          onMouseMove={handleMove}
          onMouseLeave={() => onHover?.(null)}
        >
          <defs>
            <linearGradient id="areaPos" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4ade80" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#4ade80" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="areaNeg" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#ef4444" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
            </linearGradient>
            <clipPath id="clipPos">
              <rect x="0" y="0" width={W} height={Math.max(0, zeroY)} />
            </clipPath>
            <clipPath id="clipNeg">
              <rect
                x="0"
                y={Math.max(0, zeroY)}
                width={W}
                height={Math.max(0, H - zeroY)}
              />
            </clipPath>
          </defs>

          {showGrid &&
            ticks.map((v, i) => {
              const y = yFor(v);
              return (
                <g key={i}>
                  <line
                    x1={padding.left}
                    x2={W - padding.right}
                    y1={y}
                    y2={y}
                    stroke="rgba(255,255,255,0.05)"
                    strokeDasharray={v === 0 ? "0" : "2 6"}
                    strokeWidth="1"
                  />
                  <text
                    x={W - padding.right + 8}
                    y={y - 6}
                    fill="rgba(255,255,255,0.32)"
                    fontSize="11"
                    fontFamily="JetBrains Mono, monospace"
                    textAnchor="start"
                  >
                    {moneyCompact(v)}
                  </text>
                </g>
              );
            })}

          {/* Zero baseline — only drawn when 0 is actually within the visible
              Y range. Otherwise (e.g. all-negative net worth) it'd render off
              the top of the SVG and bleed over content above via overflow. */}
          {!showGrid && 0 >= yMin && 0 <= yMax && (
            <line
              x1={padding.left}
              x2={W - padding.right}
              y1={zeroY}
              y2={zeroY}
              stroke="rgba(255,255,255,0.18)"
              strokeWidth="1"
            />
          )}

          {areaD && (
            <>
              <g clipPath="url(#clipPos)">
                <path d={areaD} fill="url(#areaPos)" />
              </g>
              <g clipPath="url(#clipNeg)">
                <path d={areaD} fill="url(#areaNeg)" />
              </g>
              <g clipPath="url(#clipPos)">
                <path
                  d={pathD}
                  stroke="#4ade80"
                  strokeWidth="2.5"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
              <g clipPath="url(#clipNeg)">
                <path
                  d={pathD}
                  stroke="#ef4444"
                  strokeWidth="2.5"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            </>
          )}

          {hoveredIdx >= 0 && (
            <line
              x1={points[hoveredIdx].x}
              x2={points[hoveredIdx].x}
              y1={padding.top - 8}
              y2={H - padding.bottom + 4}
              stroke="rgba(255,255,255,0.25)"
              strokeDasharray="3 4"
              strokeWidth="1"
            />
          )}

          {points.map((p, i) => {
            const isHover = i === hoveredIdx;
            const c = p.s.value >= 0 ? "#4ade80" : "#ef4444";
            return (
              <g key={p.s.key}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isHover ? 6 : 3.5}
                  fill={isHover ? c : "#0b0d10"}
                  stroke={c}
                  strokeWidth={isHover ? 2 : 1.5}
                />
                <circle
                  cx={p.x}
                  cy={p.y}
                  r="14"
                  fill="transparent"
                  onMouseEnter={() => onHover?.(p.s.key)}
                />
              </g>
            );
          })}

          {xLabelMarks.map((i) => (
            <text
              key={i}
              x={xFor(i)}
              // Compact: sit the baseline near the very bottom (padding.bottom
              // is only 18 in compact, so the default +20 offset pushed labels
              // off-screen). Full: leave the existing +20 breathing room.
              y={compact ? H - 5 : H - padding.bottom + 20}
              textAnchor="middle"
              fill="rgba(255,255,255,0.4)"
              fontSize={compact ? 9 : 11}
              fontFamily="Inter Tight, sans-serif"
            >
              {series[i].label}
            </text>
          ))}

          {hoveredIdx >= 0 &&
            (() => {
              const p = points[hoveredIdx];
              const s = p.s;
              const lineCount = Math.min(s.preview.length, 3);
              const labelW = 240;
              const labelH = 60 + lineCount * 14;
              let tx = p.x + 14;
              if (tx + labelW > W - padding.right) tx = p.x - labelW - 14;
              const ty = Math.max(padding.top, p.y - labelH - 4);
              return (
                <g transform={`translate(${tx}, ${ty})`}>
                  <rect
                    width={labelW}
                    height={labelH}
                    rx="10"
                    fill="rgba(20,22,28,0.94)"
                    stroke="rgba(255,255,255,0.1)"
                  />
                  <text
                    x="12"
                    y="20"
                    fill="rgba(255,255,255,0.6)"
                    fontSize="10"
                    letterSpacing="0.5"
                    fontFamily="Inter Tight, sans-serif"
                  >
                    {`WEEK OF ${s.label.toUpperCase()} · ${s.count} TX`}
                  </text>
                  <text
                    x="12"
                    y="38"
                    fill="#fff"
                    fontSize="13"
                    fontWeight="600"
                    fontFamily="Inter Tight, sans-serif"
                  >
                    Net worth {money(s.value)}
                  </text>
                  <text
                    x="12"
                    y="54"
                    fill={s.change >= 0 ? "#4ade80" : "#ef4444"}
                    fontSize="12"
                    fontWeight="500"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {s.change >= 0 ? "+" : ""}
                    {money(s.change)} this week
                  </text>
                  {s.preview.slice(0, 3).map((tx, idx) => (
                    <text
                      key={idx}
                      x="12"
                      y={68 + idx * 14}
                      fill="rgba(255,255,255,0.6)"
                      fontSize="10"
                      fontFamily="Inter Tight, sans-serif"
                    >
                      {(tx.description || "—").slice(0, 22)}{" "}
                      <tspan
                        fill={tx.amount >= 0 ? "#4ade80" : "#ef4444"}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {tx.amount >= 0 ? "+" : ""}
                        {money(tx.amount)}
                      </tspan>
                    </text>
                  ))}
                </g>
              );
            })()}
        </svg>
      )}
      {series.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-dim text-sm">
          No transactions yet — import a Copilot CSV from /import.
        </div>
      )}
    </div>
  );
}
