import type { Vault } from "./types";

// DEMO seed data. This is what a fresh / empty database is bootstrapped with,
// and it's what ships in the public repo — so it must contain NO real personal
// data. These are illustrative student-loan accounts with realistic-but-fake
// balances and rates. Your real balances live only in your private Supabase
// database (entered via Plaid sync or CSV import), never in this file.
export const SEED: Vault = {
  accounts: [
    {
      id: "demo-private-a",
      name: "Private Student Loan A",
      kind: "debt",
      balance: 24000,
      apr: 0.1575,
      rateType: "fixed",
      category: "Private student loan",
      source: "hardcoded",
    },
    {
      id: "demo-private-b",
      name: "Private Student Loan B",
      kind: "debt",
      balance: 19000,
      apr: 0.1375,
      rateType: "variable",
      category: "Private student loan",
      source: "hardcoded",
    },
    {
      id: "demo-federal-sub",
      name: "Federal Direct (Subsidized)",
      kind: "debt",
      balance: 6500,
      apr: 0, // no interest while enrolled at least half-time
      category: "Federal student loan",
      source: "hardcoded",
    },
    {
      id: "demo-federal-unsub",
      name: "Federal Direct (Unsubsidized)",
      kind: "debt",
      balance: 10000,
      apr: 0.065,
      category: "Federal student loan",
      source: "hardcoded",
    },
  ],
  snapshots: [
    {
      date: new Date().toISOString().slice(0, 10),
      balances: {
        "demo-private-a": 24000,
        "demo-private-b": 19000,
        "demo-federal-sub": 6500,
        "demo-federal-unsub": 10000,
      },
    },
  ],
  transactions: [],
  items: [],
  lastAccruedAt: new Date().toISOString(),
};

// Category metadata for transaction display (emoji + color).
// Falls through to "Other" if the category isn't listed.
export const CATEGORY_META: Record<string, { emoji: string; color: string }> = {
  Income: { emoji: "💰", color: "#4ade80" },
  Salary: { emoji: "💵", color: "#22d3ee" },
  Paycheck: { emoji: "💵", color: "#22d3ee" },
  Housing: { emoji: "🏠", color: "#f59e0b" },
  Rent: { emoji: "🏠", color: "#f59e0b" },
  Groceries: { emoji: "🛒", color: "#a3e635" },
  Food: { emoji: "🍽️", color: "#fb7185" },
  Dining: { emoji: "🍽️", color: "#fb7185" },
  Restaurants: { emoji: "🍽️", color: "#fb7185" },
  Travel: { emoji: "✈️", color: "#7c9cff" },
  Transport: { emoji: "🚗", color: "#7c9cff" },
  Car: { emoji: "🚗", color: "#7c9cff" },
  Gas: { emoji: "⛽", color: "#fbbf24" },
  Gear: { emoji: "📷", color: "#a78bfa" },
  Shopping: { emoji: "🛍️", color: "#a78bfa" },
  Shops: { emoji: "🛍️", color: "#a78bfa" },
  Software: { emoji: "💻", color: "#67e8f9" },
  Subscriptions: { emoji: "📺", color: "#67e8f9" },
  Gym: { emoji: "🏋️", color: "#22d3ee" },
  Invest: { emoji: "📈", color: "#facc15" },
  Investment: { emoji: "📈", color: "#facc15" },
  Transfer: { emoji: "🔁", color: "#94a3b8" },
  Loan: { emoji: "🎓", color: "#f87171" },
  Loans: { emoji: "🎓", color: "#f87171" },
  Health: { emoji: "🩺", color: "#34d399" },
  Entertainment: { emoji: "🎬", color: "#e879f9" },
  Utilities: { emoji: "💡", color: "#fcd34d" },
  Bills: { emoji: "🧾", color: "#cbd5e1" },
  Other: { emoji: "🧾", color: "#cbd5e1" },
};
