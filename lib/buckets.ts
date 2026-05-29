import type { Transaction } from "./types";

export type BucketSize = "day" | "week" | "month";

export type Bucket = {
  // ISO date (yyyy-mm-dd) of the bucket's anchor (Mon for week, 1st for month).
  key: string;
  // Display label, e.g. "May 25" for a week or "May" for a month.
  label: string;
  // Net worth at the END of this bucket.
  value: number;
  // Transactions that fell into this bucket, newest-first.
  transactions: Transaction[];
  // Net change inside this bucket.
  change: number;
};

function startOfWeek(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  const day = d.getDay(); // 0 = Sunday
  const diff = (day + 6) % 7; // Monday-relative
  d.setDate(d.getDate() - diff);
  return d.toISOString().slice(0, 10);
}

function startOfMonth(iso: string): string {
  return iso.slice(0, 7) + "-01";
}

function bucketKey(iso: string, size: BucketSize): string {
  if (size === "day") return iso.slice(0, 10);
  if (size === "month") return startOfMonth(iso);
  return startOfWeek(iso);
}

function formatLabel(key: string, size: BucketSize): string {
  const d = new Date(key + "T00:00:00");
  if (isNaN(d.getTime())) return key;
  if (size === "month") {
    return d.toLocaleDateString(undefined, { month: "short", year: "2-digit" });
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Build buckets that end at currentNetWorth. Working backwards:
//   openingNetWorth = currentNetWorth - sum(all transaction amounts)
// then each bucket's value is openingNetWorth + running sum through that bucket.
// This guarantees the last point equals currentNetWorth.
export function bucketSeries(
  transactions: Transaction[],
  currentNetWorth: number,
  size: BucketSize = "week",
): Bucket[] {
  if (transactions.length === 0) return [];

  const sorted = [...transactions].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const totalSum = sorted.reduce((s, t) => s + t.amount, 0);
  const opening = currentNetWorth - totalSum;

  const buckets = new Map<string, Bucket>();
  let running = opening;

  for (const tx of sorted) {
    const key = bucketKey(tx.date, size);
    let b = buckets.get(key);
    if (!b) {
      b = {
        key,
        label: formatLabel(key, size),
        value: 0,
        transactions: [],
        change: 0,
      };
      buckets.set(key, b);
    }
    b.transactions.push(tx);
    b.change += tx.amount;
    running += tx.amount;
    b.value = running;
  }

  // Sort buckets chronologically. Reverse transactions so newest-first per bucket.
  return Array.from(buckets.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((b) => ({ ...b, transactions: b.transactions.slice().reverse() }));
}

// Reverse lookup: which bucket key contains this transaction?
export function bucketKeyForTx(tx: Transaction, size: BucketSize): string {
  return bucketKey(tx.date, size);
}
