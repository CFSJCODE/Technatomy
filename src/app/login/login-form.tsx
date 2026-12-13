"use client";
import { useState } from "react";
import { api } from "@/components/api";

export function LoginForm({ next }: { next: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    const r = await api("/api/auth/login", { body: { email: f.get("email"), password: f.get("password") } });
    setBusy(false);
    if (!r.ok) { setError(r.data.message ?? "Não foi possível entrar."); return; }
    window.location.assign(next);
  }
  const field = "mt-1 w-full rounded-[6px] border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-3 py-2";
  return (
    <form method="post" onSubmit={onSubmit} className="mt-8 space-y-4">
      <label className="block">E-mail<input name="email" type="email" required autoComplete="username" className={field} /></label>
      <label className="block">Senha<input name="password" type="password" required autoComplete="current-password" className={field} /></label>
      {error && <p role="alert" className="text-[var(--tn-danger)]">⚠ {error}</p>}
      <button type="submit" disabled={busy} className="rounded-[6px] bg-[var(--tn-accent)] px-4 py-2 font-medium text-[var(--tn-on-accent)] disabled:opacity-60">{busy ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}
