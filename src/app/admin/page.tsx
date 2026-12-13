import { requirePageUser } from "@/server/auth/current";
import { withContext } from "@/server/db";
import { listCredentials } from "@/server/ai/credentials";
import { can } from "@/server/auth/rbac";
import { CredentialsPanel } from "./credentials-panel";

export const metadata = { title: "Control Center — Technatomy" };

/** Technatomy Control Center (versão inicial): cofre da chave da Anthropic. Telas completas virão do Figma. */
export default async function AdminPage() {
  const user = await requirePageUser("admin.access", "/admin");
  const creds = await withContext({ userId: user.id, role: user.role }, listCredentials);
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <p className="text-sm uppercase tracking-widest text-[var(--tn-accent)]">Technatomy Control Center</p>
      <h1 className="mt-1 text-3xl font-semibold">Chave da API da Anthropic</h1>
      <p className="mt-2 text-[var(--tn-text-muted)]">
        A chave é cifrada no servidor (AES-256-GCM, envelope) e nunca volta ao navegador: depois de salva, só o final dela aparece aqui.
      </p>
      <CredentialsPanel
        canManage={can(user.role, "admin.credentials")}
        credentials={creds.map((c) => ({ id: c.id, label: c.label, keyHint: c.keyHint, status: c.status, revoked: !!c.revokedAt,
          createdAt: c.createdAt.toISOString(), lastValidatedAt: c.lastValidatedAt?.toISOString() ?? null, lastError: c.lastError }))}
      />
      <p className="mt-10 text-sm"><a className="underline" href="/">← Status do ambiente</a></p>
    </main>
  );
}
