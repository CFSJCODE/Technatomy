import { api } from "@/components/api";

/** Peças dos formulários do Control Center que os painéis repetiam: estilos de campo e botão, a confirmação de senha e a mensagem de resultado. */
export const field = "mt-1 w-full rounded-[6px] border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-3 py-2";
export const btn = "rounded-[6px] px-3 py-2 font-medium disabled:opacity-60";
export const primaryBtn = `${btn} bg-[var(--tn-accent)] text-[var(--tn-on-accent)]`;
export const hint = "mt-1 text-xs text-[var(--tn-text-muted)]";

export type Message = { kind: "ok" | "error"; text: string };

/** Operações sensíveis pedem a senha de novo (reautenticação de 10 min no servidor). */
export async function reauth(password: string) {
  const r = await api("/api/auth/reauth", { body: { password } });
  if (!r.ok) throw new Error(r.data.message ?? "Senha incorreta.");
}

export function ResultMessage({ msg }: { msg: Message | null }) {
  if (!msg) return null;
  return (
    <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-[var(--tn-danger)]" : "text-[var(--tn-success)]"}>
      {msg.kind === "error" ? "⚠ " : "✓ "}{msg.text}
    </p>
  );
}

/** A confirmação da senha de quem administra, dentro do próprio formulário (o app não tem diálogo). */
export function PasswordConfirm({ name = "password", label = "Sua senha do Technatomy (confirmação)" }: { name?: string; label?: string }) {
  return <label className="block">{label}<input name={name} type="password" required autoComplete="current-password" className={field} /></label>;
}

/** Erro de rede ou de leitura vira a mesma mensagem de falha que um erro do servidor. */
export const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);
