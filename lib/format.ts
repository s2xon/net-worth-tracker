const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

const usd4 = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

const usdCompact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

export function money(n: number): string {
  return usd.format(n);
}

export function money4(n: number): string {
  return usd4.format(n);
}

export function moneyCompact(n: number): string {
  return usdCompact.format(n);
}

export function signed(n: number): string {
  const s = money(Math.abs(n));
  return n < 0 ? `-${s}` : n > 0 ? `+${s}` : s;
}

export function shortDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso + (iso.length === 10 ? "T00:00:00" : ""));
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function fullDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso + (iso.length === 10 ? "T00:00:00" : ""));
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function monthLabel(yyyyMm: string): string {
  const d = new Date(yyyyMm + "-01T00:00:00");
  if (isNaN(d.getTime())) return yyyyMm;
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}
