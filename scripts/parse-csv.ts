// One-off: parse a Copilot CSV with the app's own parser and emit the
// { rows } body that POST /api/import expects. Reuses lib/csv.ts so parsing is
// identical to the in-app /import page.
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { detectMapping, parseCSV, rowsToTransactions } from "../lib/csv";

const csvPath = process.argv[2] ?? join(homedir(), "Downloads/transactions.csv");
const outPath = process.argv[3] ?? "/tmp/nwt-rows.json";

const text = readFileSync(csvPath, "utf8");
const matrix = parseCSV(text);
const mapping = detectMapping(matrix[0]);
// includeExcluded: true matches the /import page's default checkbox state.
const { parsed, errors } = rowsToTransactions(matrix, mapping, {
  includeExcluded: true,
});

writeFileSync(outPath, JSON.stringify({ rows: parsed }));

console.log(`Parsed ${csvPath}`);
console.log(`  isCopilot: ${mapping.isCopilot}`);
console.log(`  mapping:`, mapping);
console.log(`  rows: ${parsed.length}, skipped(bad): ${errors.length}`);
const accounts = new Set(parsed.map((r) => r.account ?? "Imported"));
console.log(`  distinct accounts: ${[...accounts].join(", ")}`);
console.log(`  wrote ${outPath}`);
