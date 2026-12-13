"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/components/api";
import { btn, errorText, field, hint, PasswordConfirm, primaryBtn, reauth, ResultMessage, type Message } from "./admin-form";

export type Role = "super_admin" | "admin" | "editor" | "viewer";
export const ROLE_LABEL: Record<Role, string> = { super_admin: "Super Admin", admin: "Admin", editor: "Editor", viewer: "Leitor" };

export type ManagedUser = { id: string; displayName: string; email: string; role: Role; status: "active" | "blocked"; activeSessions: number };

/** Confirma a senha de quem administra e só então manda o pedido; qualquer falha vira uma mensagem na tela. */
async function confirmed<T>(f: FormData, send: () => Promise<{ ok: boolean; data: T & { message?: string } }>, fallback: string): Promise<T> {
  await reauth(String(f.get("password")));
  const r = await send();
  if (!r.ok) throw new Error(r.data.message ?? fallback);
  return r.data;
}

/** Papel, situação e sessões de uma conta, e a senha nova dela. */
export function ManageUser({ user, assignable }: { user: ManagedUser; assignable: Role[] }) {
  const router = useRouter();
  const [saveMsg, setSaveMsg] = useState<Message | null>(null);
  const [saving, setSaving] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<Message | null>(null);
  const [settingPassword, setSettingPassword] = useState(false);

  async function onSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const role = String(f.get("role")) as Role;
    const status = String(f.get("status")) as ManagedUser["status"];
    const revokeSessions = f.get("revokeSessions") === "on";
    const body = { ...(role !== user.role && { role }), ...(status !== user.status && { status }), ...(revokeSessions && { revokeSessions: true }) };
    if (Object.keys(body).length === 0) { setSaveMsg({ kind: "error", text: "Nenhuma alteração para salvar." }); return; }
    setSaving(true); setSaveMsg(null);
    try {
      const done = await confirmed<{ sessionsRevoked: number }>(f, () => api(`/api/admin/users/${user.id}`, { method: "PATCH", body }), "Falha ao salvar.");
      form.reset();
      setSaveMsg({ kind: "ok", text: `Alterações salvas.${done.sessionsRevoked > 0 ? ` ${done.sessionsRevoked} sessão(ões) encerrada(s).` : ""}` });
      router.refresh();
    } catch (err) { setSaveMsg({ kind: "error", text: errorText(err, "Erro.") }); }
    finally { setSaving(false); }
  }

  async function onPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setSettingPassword(true); setPasswordMsg(null);
    try {
      const done = await confirmed<{ sessionsRevoked: number }>(f, () => api(`/api/admin/users/${user.id}/password`, { body: { password: String(f.get("newPassword")) } }), "Falha ao definir a senha.");
      form.reset();
      setPasswordMsg({ kind: "ok", text: `Senha definida.${done.sessionsRevoked > 0 ? ` ${done.sessionsRevoked} sessão(ões) encerrada(s).` : ""}` });
      router.refresh();
    } catch (err) { setPasswordMsg({ kind: "error", text: errorText(err, "Erro.") }); }
    finally { setSettingPassword(false); }
  }

  return (
    <section aria-labelledby="manage" className="mt-8 rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-5">
      <h2 id="manage" className="text-lg font-semibold">Gerenciar {user.displayName}</h2>
      <p className="mt-1 text-sm text-[var(--tn-text-muted)]">{user.email} · {user.activeSessions} sessão(ões) ativa(s)</p>

      <form method="post" onSubmit={onSave} className="mt-4 space-y-4">
        <label className="block">Papel
          <select name="role" defaultValue={user.role} className={field}>
            {assignable.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </label>
        <label className="block">Situação
          <select name="status" defaultValue={user.status} aria-describedby="manage-status" className={field}>
            <option value="active">Ativo</option>
            <option value="blocked">Bloqueado</option>
          </select>
        </label>
        <p id="manage-status" className={hint}>Trocar o papel ou bloquear encerra as sessões ativas da pessoa. Reativar também libera quem ficou preso por tentativas erradas de senha.</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="revokeSessions" /> Encerrar as sessões ativas agora</label>
        <PasswordConfirm />
        <button disabled={saving} className={primaryBtn}>{saving ? "Salvando…" : "Salvar alterações"}</button>
        <ResultMessage msg={saveMsg} />
      </form>

      <form method="post" onSubmit={onPassword} aria-labelledby="reset" className="mt-8 space-y-4 border-t border-[var(--tn-border)] pt-6">
        <h3 id="reset" className="font-semibold">Definir uma nova senha</h3>
        <label className="block">Nova senha (mínimo de 12 caracteres)
          <input name="newPassword" type="password" required minLength={12} maxLength={256} autoComplete="new-password" aria-describedby="reset-hint" className={field} />
        </label>
        <p id="reset-hint" className={hint}>Combine a senha com a pessoa fora do sistema: o Technatomy não envia e-mail. As sessões abertas dela são encerradas.</p>
        <PasswordConfirm />
        <button disabled={settingPassword} className={`${btn} border border-[var(--tn-border-input)]`}>{settingPassword ? "Salvando…" : "Definir nova senha"}</button>
        <ResultMessage msg={passwordMsg} />
      </form>
    </section>
  );
}

/** Uma conta nova, com a senha inicial combinada fora do sistema. */
export function NewUser({ assignable }: { assignable: Role[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);

  async function onCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true); setMsg(null);
    try {
      await confirmed(f, () => api("/api/admin/users", { body: { displayName: String(f.get("displayName")), email: String(f.get("email")), role: String(f.get("role")), password: String(f.get("newPassword")) } }), "Falha ao criar.");
      form.reset();
      setMsg({ kind: "ok", text: `Conta criada para ${String(f.get("displayName")).trim()}.` });
      router.refresh();
    } catch (err) { setMsg({ kind: "error", text: errorText(err, "Erro.") }); }
    finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="new-user" className="mt-8">
      <h2 id="new-user" className="text-lg font-semibold">Novo usuário</h2>
      <p className="mt-1 text-sm text-[var(--tn-text-muted)]">A senha inicial é combinada com a pessoa fora do sistema: o Technatomy não envia e-mail.</p>
      <form method="post" onSubmit={onCreate} aria-labelledby="new-user" className="mt-4 space-y-4" autoComplete="off">
        <label className="block">Nome<input name="displayName" required maxLength={80} className={field} /></label>
        <label className="block">E-mail<input name="email" type="email" required maxLength={254} autoComplete="off" className={field} /></label>
        <label className="block">Papel
          <select name="role" defaultValue="editor" className={field}>
            {assignable.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </label>
        <label className="block">Senha inicial (mínimo de 12 caracteres)<input name="newPassword" type="password" required minLength={12} maxLength={256} autoComplete="new-password" className={field} /></label>
        <PasswordConfirm />
        <button disabled={busy} className={primaryBtn}>{busy ? "Criando…" : "Criar usuário"}</button>
      </form>
      <div className="mt-4"><ResultMessage msg={msg} /></div>
    </section>
  );
}
