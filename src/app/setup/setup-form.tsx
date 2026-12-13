"use client";
import { useState } from "react";

export function SetupForm() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("confirm")) { setError("As senhas não conferem."); return; }
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/setup", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: f.get("email"), displayName: f.get("displayName"), password: f.get("password") }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.message ?? data.issues?.[0]?.message ?? "Falha na configuração."); return; }
      setDone(true);
    } finally { setBusy(false); }
  }

  if (done) return (
    <div role="status" className="mt-8 rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-4">
      <p className="font-medium">✓ Configuração concluída.</p>
      <p className="mt-1 text-sm text-[var(--tn-text-muted)]">Super Administrador criado, perfis, skills e 3 demos publicados.</p>
      <a href="/" className="mt-3 inline-block underline">Ver o status do ambiente</a>
    </div>
  );

  const field = "mt-1 w-full rounded-[6px] border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-3 py-2";
  return (
    <form method="post" onSubmit={onSubmit} className="mt-8 space-y-4" noValidate={false}>
      <label className="block">Nome<input name="displayName" required maxLength={80} autoComplete="name" className={field} /></label>
      <label className="block">E-mail<input name="email" type="email" required autoComplete="username" className={field} /></label>
      <label className="block">Senha (mínimo 12 caracteres)<input name="password" type="password" required minLength={12} autoComplete="new-password" className={field} /></label>
      <label className="block">Confirmar senha<input name="confirm" type="password" required minLength={12} autoComplete="new-password" className={field} /></label>
      {error && <p role="alert" className="text-[var(--tn-danger)]">⚠ {error}</p>}
      <button disabled={busy} className="rounded-[6px] bg-[var(--tn-accent)] px-4 py-2 font-medium text-[var(--tn-on-accent)] disabled:opacity-60">
        {busy ? "Configurando…" : "Criar administrador"}
      </button>
    </form>
  );
}
