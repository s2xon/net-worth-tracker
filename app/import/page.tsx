"use client";

import { useEffect, useState } from "react";
import {
  detectMapping,
  parseCSV,
  rowsToTransactions,
  type CSVMapping,
  type ParsedRow,
} from "@/lib/csv";
import { money, shortDate } from "@/lib/format";

export default function ImportPage() {
  useEffect(() => {
    document.body.classList.add("scrollable");
    return () => document.body.classList.remove("scrollable");
  }, []);

  const [filename, setFilename] = useState<string | null>(null);
  const [rawMatrix, setRawMatrix] = useState<string[][] | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<CSVMapping | null>(null);
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [includeExcluded, setIncludeExcluded] = useState(true);
  const [result, setResult] = useState<string | null>(null);

  const reparse = (
    matrix: string[][],
    m: CSVMapping,
    withExcluded: boolean,
  ) => {
    const { parsed, errors } = rowsToTransactions(matrix, m, {
      includeExcluded: withExcluded,
    });
    setRows(parsed);
    setErrors(errors);
  };

  const handleFile = async (file: File) => {
    setResult(null);
    setFilename(file.name);
    const text = await file.text();
    const matrix = parseCSV(text);
    if (matrix.length < 2) {
      setErrors(["file appears empty"]);
      setRows([]);
      return;
    }
    const hdrs = matrix[0];
    const m = detectMapping(hdrs);
    setRawMatrix(matrix);
    setHeaders(hdrs);
    setMapping(m);
    reparse(matrix, m, includeExcluded);
  };

  const toggleExcluded = (next: boolean) => {
    setIncludeExcluded(next);
    if (rawMatrix && mapping) reparse(rawMatrix, mapping, next);
  };

  const handleImport = async () => {
    setImporting(true);
    setResult(null);
    try {
      const r = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows }),
      });
      const j = await r.json();
      if (j.ok) {
        setResult(
          `Imported ${j.addedTx} transactions, added ${j.addedAccounts} new accounts. ` +
            `Skipped ${j.skippedDup} duplicates, ${j.skippedExcluded} excluded.`,
        );
      } else {
        setResult(`Error: ${j.error}`);
      }
    } catch (e) {
      setResult(`Error: ${String(e)}`);
    } finally {
      setImporting(false);
    }
  };

  const handleReset = async () => {
    if (
      !confirm(
        "Wipe all transactions and CSV-imported accounts? Hardcoded loans are kept.",
      )
    )
      return;
    setImporting(true);
    setResult(null);
    try {
      const r = await fetch("/api/data", { method: "DELETE" });
      const j = await r.json();
      if (j.ok) setResult("Reset. Drop a fresh CSV to import.");
      else setResult(`Error: ${j.error}`);
    } finally {
      setImporting(false);
    }
  };

  const previewRows = rows.slice(0, 8);

  return (
    <main className="min-h-screen max-w-3xl mx-auto p-6 md:p-10">
      <header className="flex items-baseline justify-between mb-8">
        <div>
          <h1 className="text-xs uppercase tracking-widest text-white/50">
            Import
          </h1>
          <p className="text-3xl mt-1">Copilot CSV</p>
          <p className="text-xs text-white/40 mt-1">
            Drop or pick a CSV exported from Copilot Money (or any app with{" "}
            <span className="mono">date / amount / name / category / account</span>{" "}
            columns).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleReset}
            disabled={importing}
            className="text-xs text-white/60 hover:text-neg border border-white/10 rounded-md px-2 py-1 disabled:opacity-40"
          >
            Reset all data
          </button>
          <a
            href="/"
            className="text-xs text-white/60 hover:text-white border border-white/10 rounded-md px-2 py-1"
          >
            ← Dashboard
          </a>
        </div>
      </header>

      <DropZone
        filename={filename}
        onFile={handleFile}
      />

      {headers.length > 0 && mapping && (
        <section className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
            <h2 className="text-[10px] uppercase tracking-[0.18em] text-white/50 font-semibold">
              Column mapping
            </h2>
            <div className="flex items-center gap-3">
              <label className="text-[10px] text-white/70 flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeExcluded}
                  onChange={(e) => toggleExcluded(e.target.checked)}
                  className="accent-accent"
                />
                Include rows marked excluded
              </label>
              {mapping.isCopilot && (
                <span className="text-[10px] text-accent border border-accent/30 rounded-full px-2 py-0.5 mono">
                  Copilot · flipping signs
                </span>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-2 text-xs">
            <Map label="Date" col={mapping.date} headers={headers} />
            <Map label="Amount" col={mapping.amount} headers={headers} />
            <Map label="Description" col={mapping.description} headers={headers} />
            <Map label="Category" col={mapping.category} headers={headers} />
            <Map label="Account" col={mapping.account} headers={headers} />
            <Map label="Excluded" col={mapping.excluded} headers={headers} />
          </div>
        </section>
      )}

      {rows.length > 0 && (
        <section className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[10px] uppercase tracking-[0.18em] text-white/50 font-semibold">
              Preview · {rows.length} rows
            </h2>
            {errors.length > 0 && (
              <span className="text-[10px] text-neg">
                {errors.length} skipped (bad rows)
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-white/40 text-[10px] uppercase tracking-wider">
                  <th className="py-1 pr-3">Date</th>
                  <th className="py-1 pr-3">Description</th>
                  <th className="py-1 pr-3">Category</th>
                  <th className="py-1 pr-3">Account</th>
                  <th className="py-1 pr-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((r, i) => (
                  <tr key={i} className="border-t border-white/5">
                    <td className="py-1 pr-3 mono">{shortDate(r.date)}</td>
                    <td className="py-1 pr-3 truncate max-w-[200px]">
                      {r.description}
                    </td>
                    <td className="py-1 pr-3 text-white/60">
                      {r.category ?? "—"}
                    </td>
                    <td className="py-1 pr-3 text-white/60">
                      {r.account ?? "—"}
                    </td>
                    <td
                      className="py-1 pr-3 mono text-right"
                      style={{ color: r.amount >= 0 ? "#4ade80" : "#ef4444" }}
                    >
                      {r.amount >= 0 ? "+" : ""}
                      {money(r.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > previewRows.length && (
              <p className="text-[10px] text-white/40 mt-2">
                … {rows.length - previewRows.length} more not shown
              </p>
            )}
          </div>
        </section>
      )}

      {rows.length > 0 && (
        <div className="mt-6 flex items-center justify-end gap-3">
          {result && (
            <span className="text-xs text-white/70 flex-1">{result}</span>
          )}
          <button
            onClick={handleImport}
            disabled={importing}
            className="text-sm font-semibold bg-accent text-bg rounded-md px-4 py-2 disabled:opacity-40"
          >
            {importing ? "Importing…" : `Import ${rows.length} transactions`}
          </button>
        </div>
      )}
    </main>
  );
}

function Map({
  label,
  col,
  headers,
}: {
  label: string;
  col: number;
  headers: string[];
}) {
  const match = col >= 0 ? headers[col] : null;
  return (
    <div className="flex items-baseline gap-2">
      <span className="text-white/50 w-24 shrink-0">{label}</span>
      <span className={`mono ${match ? "text-white" : "text-neg"}`}>
        {match ?? "— not found —"}
      </span>
    </div>
  );
}

function DropZone({
  filename,
  onFile,
}: {
  filename: string | null;
  onFile: (f: File) => void;
}) {
  const [drag, setDrag] = useState(false);
  return (
    <label
      className="block rounded-xl border-2 border-dashed border-white/15 p-12 text-center cursor-pointer transition-colors hover:border-white/30"
      style={{ background: drag ? "rgba(124,156,255,0.06)" : "transparent" }}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
    >
      <input
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
        }}
      />
      <div className="text-sm text-white/70">
        {filename ? (
          <>
            <span className="text-white">{filename}</span>
            <span className="text-white/40 ml-2">— click or drop to replace</span>
          </>
        ) : (
          <>Drop CSV here, or click to pick</>
        )}
      </div>
    </label>
  );
}
