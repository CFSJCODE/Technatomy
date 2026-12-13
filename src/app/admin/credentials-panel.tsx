"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/components/api";

type Cred = { id: string; label: string; keyHint: string; status: string; revoked: boolean; createdAt: string; lastValidatedAt: string | null; lastError: string | null };

const STATUS: Record<string, { icon: string; text: string; color: string }> = {
  valid: { icon: "✓", text: "Válida", color: "var(--tn-success)" },
  invalid: { icon: "✕", text: "Inválida", color: "var(--tn-danger)" },
  unverified: { icon: "?", text: "Não verificada", color: "var(--tn-warning)" },
  revoked: { icon: "—", text: "Revogada", color: "var(--tn-text-subtle)" },
};

const field = "mt-1 w-full rounded-[6px] border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-3 py-2";
const btn = "rounded-[6px] px-3 py-2 font-medium disabled:opacity-60";

export function CredentialsPanel({ credentials, canManage }: { credentials: Cred[]; canManage: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [ack, setAck] = useState(false);
  const active = credentials.find((c) => !c.revoked);

  /** Operações sensíveis pedem a senha de novo (reautenticação de 10 min no servidor). */
  async function reauth(password: string) {
    const r = await api("/api/auth/reauth", { body: { password } });
    if (!r.ok) throw new Error(r.data.message ?? "Senha incorreta.");
  }

  async function onSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true); setMsg(null);
    try {
      await reauth(String(f.get("password")));
      const r = await api<{ id: string }>("/api/admin/credentials", { body: { apiKey: String(f.get("apiKey")), label: String(f.get("label") || "Chave principal") } });
      if (!r.ok) throw new Error(r.data.message ?? "Falha ao salvar.");
      form.reset();
      const t = await api<{ ok: boolean; detail: string }>(`/api/admin/credentials/${r.data.id}/test`, { body: { mode: "auth" } });
      setMsg(t.data.ok ? { kind: "ok", text: `Chave salva e autenticada. ${t.data.detail}` } : { kind: "error", text: `Chave salva, mas o teste falhou: ${t.data.detail}` });
      router.refresh();
    } catch (err) { setMsg({ kind: "error", text: err instanceof Error ? err.message : "Erro." }); }
    finally { setBusy(false); }
  }

  async function onTest(mode: "auth" | "generation") {
    if (!active) return;
    setBusy(true); setMsg(null);
    const r = await api<{ ok: boolean; detail: string; latencyMs: number }>(`/api/admin/credentials/${active.id}/test`, { body: { mode, acknowledgeCost: mode === "generation" ? ack : undefined } });
    setBusy(false);
    setMsg(r.ok && r.data.ok ? { kind: "ok", text: `${r.data.detail} (${r.data.latencyMs} ms)` } : { kind: "error", text: r.data.detail ?? r.data.message ?? "Teste falhou." });
    router.refresh();
  }

  async function onRevoke() {
    if (!active) return;
    const password = window.prompt("Para revogar, confirme sua senha:");
    if (!password) return;
    setBusy(true); setMsg(null);
    try {
      await reauth(password);
      const r = await api(`/api/admin/credentials/${active.id}`, { method: "DELETE" });
      if (!r.ok) throw new Error(r.data.message ?? "Falha ao revogar.");
      setMsg({ kind: "ok", text: "Chave revogada." });
      router.refresh();
    } catch (err) { setMsg({ kind: "error", text: err instanceof Error ? err.message : "Erro." }); }
    finally { setBusy(false); }
  }

  return (
    <div className="mt-8 space-y-8">
      <section aria-labelledby="active" className="rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-5">
        <h2 id="active" className="text-lg font-semibold">Chave ativa</h2>
        {active ? (
          <>
            <p className="mt-2 font-mono">{active.keyHint}</p>
            <p className="mt-1 text-sm">
              <span style={{ color: STATUS[active.status]?.color }} aria-hidden>{STATUS[active.status]?.icon} </span>
              {STATUS[active.status]?.text ?? active.status}
              {active.lastValidatedAt && <span className="text-[var(--tn-text-muted)]"> · verificada em {new Date(active.lastValidatedAt).toLocaleString("pt-BR")}</span>}
            </p>
            {active.lastError && <p className="mt-1 text-sm text-[var(--tn-text-muted)]">Último erro: {active.lastError}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button disabled={busy} onClick={() => onTest("auth")} className={`${btn} border border-[var(--tn-border-input)]`}>Testar autenticação (sem custo)</button>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> Entendo que o teste de geração pode gerar uma cobrança mínima</label>
              <button disabled={busy || !ack} onClick={() => onTest("generation")} className={`${btn} border border-[var(--tn-border-input)]`}>Testar geração</button>
              {canManage && <button disabled={busy} onClick={onRevoke} className={`${btn} text-[var(--tn-danger)]`}>Revogar</button>}
            </div>
          </>
        ) : <p className="mt-2 text-[var(--tn-text-muted)]">Nenhuma chave cadastrada. A geração por IA fica desativada até você cadastrar uma.</p>}
      </section>

      {msg && <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-[var(--tn-danger)]" : "text-[var(--tn-success)]"}>{msg.kind === "error" ? "⚠ " : "✓ "}{msg.text}</p>}

      {canManage ? (
        <section aria-labelledby="new">
          <h2 id="new" className="text-lg font-semibold">{active ? "Substituir a chave" : "Cadastrar a chave"}</h2>
          <p className="mt-1 text-sm text-[var(--tn-text-muted)]">Crie a chave em console.anthropic.com → API Keys. Ao salvar, a chave anterior é revogada.</p>
          <form method="post" onSubmit={onSave} className="mt-4 space-y-4" autoComplete="off">
            <label className="block">Nome<input name="label" defaultValue="Chave principal" maxLength={80} className={field} /></label>
            <label className="block">Chave da API (sk-ant-…)<input name="apiKey" type="password" required minLength={20} spellCheck={false} autoComplete="off" className={`${field} font-mono`} /></label>
            <label className="block">Sua senha do Technatomy (confirmação)<input name="password" type="password" required autoComplete="current-password" className={field} /></label>
            <button disabled={busy} className={`${btn} bg-[var(--tn-accent)] text-[var(--tn-on-accent)]`}>{busy ? "Salvando…" : "Salvar com segurança"}</button>
          </form>
        </section>
      ) : <p className="text-sm text-[var(--tn-text-muted)]">Só o Super Administrador pode cadastrar ou revogar a chave.</p>}
    </div>
  );
}
