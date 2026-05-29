"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

// Only allow same-origin redirect targets. Anything that doesn't start with
// a single forward slash, or that starts with "//" (protocol-relative URL,
// which the browser treats as cross-origin), falls back to /import.
function safeNext(raw: string | null): string {
  if (!raw) return "/import";
  if (!raw.startsWith("/")) return "/import";
  if (raw.startsWith("//")) return "/import";
  // Reject backslashes — some browsers historically treat \ as / in URLs
  // and that can be used to smuggle a cross-origin redirect past a naive check.
  if (raw.includes("\\")) return "/import";
  return raw;
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (r.ok) {
        router.replace(next);
        router.refresh();
      } else {
        const j = await r.json().catch(() => ({}));
        setError(j.error ?? "Login failed.");
      }
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-xs flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-6"
      >
        <h1 className="text-xs uppercase tracking-widest text-white/50">
          Admin login
        </h1>
        <p className="text-[11px] text-white/40 -mt-1">
          Required to sync, import, or edit. The public dashboard needs no login.
        </p>
        <input
          type="password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          className="bg-black/30 border border-white/10 rounded-md px-3 py-2 text-sm outline-none focus:border-accent"
        />
        {error && <span className="text-xs text-neg">{error}</span>}
        <button
          type="submit"
          disabled={busy || !password}
          className="text-sm font-semibold bg-accent text-bg rounded-md px-4 py-2 disabled:opacity-40"
        >
          {busy ? "Checking…" : "Log in"}
        </button>
        <a href="/" className="text-[11px] text-white/40 hover:text-white text-center">
          ← Back to dashboard
        </a>
      </form>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
