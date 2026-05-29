// Minimal RFC 4180-ish CSV parser. Handles quoted fields, escaped quotes,
// CRLF / LF line endings. Not a general-purpose lib — sized for personal
// finance exports up to a few thousand rows.
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let i = 0;
  let inQuotes = false;
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      cell += c;
      i++;
      continue;
    }
    if (c === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (c === ",") {
      row.push(cell);
      cell = "";
      i++;
      continue;
    }
    if (c === "\r") {
      i++;
      continue;
    }
    if (c === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
      continue;
    }
    cell += c;
    i++;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// Header normalization — Copilot exports use varying capitalization across
// versions; lowercase + strip non-letters so "Posted Date" and "Date" both
// land on "date".
function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Pick the first present header column from a candidate list.
function pickIndex(
  headers: string[],
  candidates: string[],
): number {
  const normalized = headers.map(normHeader);
  for (const cand of candidates) {
    const idx = normalized.indexOf(normHeader(cand));
    if (idx >= 0) return idx;
  }
  return -1;
}

export type ParsedRow = {
  date: string; // ISO yyyy-mm-dd
  amount: number; // signed: positive = inflow, negative = outflow
  description: string;
  category?: string;
  account?: string;
  excluded?: boolean;
};

const DATE_COLS = ["date", "posted date", "transaction date"];
const AMOUNT_COLS = ["amount"];
const NAME_COLS = ["name", "description", "merchant", "payee"];
const CATEGORY_COLS = ["category", "parent category"];
const ACCOUNT_COLS = ["account", "account name"];
const EXCLUDED_COLS = ["excluded", "hidden"];

// Copilot's amount sign convention: negative for expenses, positive for income.
// We preserve that — the app treats positive as inflow/asset-deposit and
// negative as outflow/spend, which matches.
function parseAmount(raw: string): number {
  if (!raw) return NaN;
  // Strip $, commas, whitespace, parentheses (which sometimes wrap negatives)
  let s = raw.trim();
  let neg = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$,\s]/g, "");
  const n = parseFloat(s);
  if (isNaN(n)) return NaN;
  return neg ? -Math.abs(n) : n;
}

function parseDate(raw: string): string {
  if (!raw) return "";
  const s = raw.trim();
  // Already ISO?
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // M/D/YYYY or MM/DD/YYYY
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const mo = m[1].padStart(2, "0");
    const da = m[2].padStart(2, "0");
    const yr =
      m[3].length === 2 ? (parseInt(m[3], 10) > 50 ? "19" : "20") + m[3] : m[3];
    return `${yr}-${mo}-${da}`;
  }
  const d = new Date(s);
  if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return "";
}

export type CSVMapping = {
  date: number;
  amount: number;
  description: number;
  category: number;
  account: number;
  excluded: number;
  // True when the file is a Copilot Money export — Copilot stores expenses as
  // positive numbers and income as negative, which is the inverse of how this
  // app stores amounts. When set, rowsToTransactions negates each row.
  isCopilot: boolean;
};

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isCopilotFormat(headers: string[]): boolean {
  const norm = headers.map(normalize);
  // "parent category" and "account mask" are distinctive Copilot columns.
  return (
    norm.includes("parentcategory") ||
    norm.includes("accountmask") ||
    (norm.includes("excluded") && norm.includes("recurring"))
  );
}

export function detectMapping(headers: string[]): CSVMapping {
  return {
    date: pickIndex(headers, DATE_COLS),
    amount: pickIndex(headers, AMOUNT_COLS),
    description: pickIndex(headers, NAME_COLS),
    category: pickIndex(headers, CATEGORY_COLS),
    account: pickIndex(headers, ACCOUNT_COLS),
    excluded: pickIndex(headers, EXCLUDED_COLS),
    isCopilot: isCopilotFormat(headers),
  };
}

export function rowsToTransactions(
  rows: string[][],
  mapping: CSVMapping,
  opts?: { includeExcluded?: boolean },
): { parsed: ParsedRow[]; errors: string[] } {
  const parsed: ParsedRow[] = [];
  const errors: string[] = [];
  const includeExcluded = opts?.includeExcluded ?? false;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const dateStr = mapping.date >= 0 ? r[mapping.date] : "";
    const amountStr = mapping.amount >= 0 ? r[mapping.amount] : "";
    const date = parseDate(dateStr);
    const amount = parseAmount(amountStr);
    if (!date || isNaN(amount)) {
      errors.push(`row ${i + 1}: skipped (bad date or amount)`);
      continue;
    }
    // Flip sign for Copilot exports. In Copilot, +6.25 = a Starbucks expense;
    // we want -6.25. -0.41 = a deposit; we want +0.41.
    const signedAmount = mapping.isCopilot ? -amount : amount;
    const isExcluded =
      mapping.excluded >= 0
        ? /^(true|yes|1)$/i.test(r[mapping.excluded] ?? "")
        : false;
    // Drop excluded rows unless the user explicitly opted in. Copilot users
    // commonly exclude paychecks (because they're already counted via the
    // deposit-into-account view), which makes net worth look flat.
    if (isExcluded && !includeExcluded) continue;
    parsed.push({
      date,
      amount: signedAmount,
      description: (mapping.description >= 0 ? r[mapping.description] : "")
        .trim(),
      category:
        mapping.category >= 0 ? r[mapping.category]?.trim() || undefined : undefined,
      account:
        mapping.account >= 0 ? r[mapping.account]?.trim() || undefined : undefined,
      excluded: isExcluded,
    });
  }
  return { parsed, errors };
}
