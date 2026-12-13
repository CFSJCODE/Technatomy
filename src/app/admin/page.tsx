import Link from "next/link";
import { Activity, KeyRound, Users, SlidersHorizontal, ScrollText, CircleCheck, CircleAlert } from "lucide-react";
import { AppShell, PageHeader } from "@/components/shell/app-shell";
import { requirePageUser } from "@/server/auth/current";
import { asSystem, withContext } from "@/server/db";
import { listCredentials } from "@/server/ai/credentials";
import { getAiSettings, monthSpendUsd } from "@/server/ai/settings";
import { listProfilesForAdmin } from "@/server/ai/profiles";
import { callTimeLimitSeconds } from "@/server/ai/runner";
import { can, canAssignRole } from "@/server/auth/rbac";
import { runHealthChecks } from "@/server/health";
import { generationBlocker } from "@/lib/profile-form";
import { CredentialsPanel } from "./credentials-panel";
import { ProfileEditor } from "./profiles-panel";
import { ManageUser, NewUser, type Role as PanelRole } from "./users-panel";

export const metadata = { title: "Control Center · Technatomy" };

const TABS = [
  { id: "overview", label: "Visão geral", icon: Activity },
  { id: "ai", label: "Chave de IA", icon: KeyRound },
  { id: "users", label: "Usuários", icon: Users },
  { id: "profiles", label: "Perfis de geração", icon: SlidersHorizontal },
  { id: "audit", label: "Auditoria", icon: ScrollText },
] as const;
type Tab = (typeof TABS)[number]["id"];

const ROLE: Record<string, string> = { super_admin: "Super Admin", admin: "Admin", editor: "Editor", viewer: "Leitor" };
const fmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const d = (x: Date | null) => (x ? fmt.format(x) : "—");

/** Technatomy Control Center. */
export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string; user?: string }> }) {
  const user = await requirePageUser("admin.access", "/admin");
  const query = await searchParams;
  const raw = query.tab;
  const tab: Tab = TABS.some((t) => t.id === raw) ? (raw as Tab) : "overview";
  const ctx = { userId: user.id, role: user.role };
  return (
    <AppShell>
      <PageHeader eyebrow="Technatomy Control Center" title="Administração" description="Saúde do ambiente, credencial da Anthropic, usuários, perfis de geração e trilha de auditoria." />
      <nav aria-label="Seções do Control Center" className="flex gap-1 overflow-x-auto border-b border-[var(--tn-border)] px-1 md:px-6">
        {TABS.map(({ id, label, icon: Icon }) => (
          <Link key={id} href={`/admin?tab=${id}`} aria-current={tab === id ? "page" : undefined}
            className={`flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-3 text-sm ${tab === id ? "border-[var(--tn-accent)] font-semibold" : "border-transparent text-[var(--tn-text-muted)] hover:text-[var(--tn-text)]"}`}>
            <Icon size={15} />{label}
          </Link>
        ))}
      </nav>
      <div className="px-4 py-6 md:px-8">
        {tab === "overview" && <Overview ctx={ctx} />}
        {tab === "ai" && <AiTab ctx={ctx} canManage={can(user.role, "admin.credentials")} />}
        {tab === "users" && <UsersTab me={user} selected={query.user} />}
        {tab === "profiles" && <ProfilesTab ctx={ctx} />}
        {tab === "audit" && <AuditTab ctx={ctx} />}
      </div>
    </AppShell>
  );
}

type Ctx = { userId: string; role: "super_admin" | "admin" | "editor" | "viewer" };

async function Overview({ ctx }: { ctx: Ctx }) {
  const [checks, data] = await Promise.all([
    runHealthChecks(),
    withContext(ctx, async (tx) => {
      const [c] = await tx<{ users: number; projects: number; active_jobs: number; jobs_30d: number; failed_30d: number; tokens_month: string }[]>`select
        (select count(*)::int from users) as users,
        (select count(*)::int from projects where deleted_at is null) as projects,
        (select count(*)::int from generation_jobs where status in ('queued','running')) as active_jobs,
        (select count(*)::int from generation_jobs where created_at > now() - interval '30 days') as jobs_30d,
        (select count(*)::int from generation_jobs where status = 'failed' and created_at > now() - interval '30 days') as failed_30d,
        (select coalesce(sum(input_tokens + output_tokens), 0)::bigint from usage_events where created_at >= date_trunc('month', now())) as tokens_month`;
      const settings = await getAiSettings(tx);
      return { c: c!, spent: await monthSpendUsd(tx), budget: settings.monthlyBudgetUsd };
    }),
  ]);
  const ok = checks.filter((x) => x.ok).length;
  const pct = data.budget > 0 ? Math.min(100, (data.spent / data.budget) * 100) : 0;
  return (
    <div className="space-y-8">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {[["Usuários", data.c.users], ["Projetos", data.c.projects], ["Gerações ativas", data.c.active_jobs], ["Gerações (30 dias)", data.c.jobs_30d], ["Falhas (30 dias)", data.c.failed_30d]].map(([l, v]) => (
          <div key={l as string} className="rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-4">
            <dt className="text-xs text-[var(--tn-text-muted)]">{l}</dt><dd className="mt-1 font-mono text-2xl">{v}</dd>
          </div>
        ))}
      </dl>
      <section className="rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-5">
        <h2 className="font-semibold">Orçamento mensal de IA</h2>
        <p className="mt-1 text-sm text-[var(--tn-text-muted)]">US$ {data.spent.toFixed(2)} de US$ {data.budget.toFixed(2)} · {Number(data.c.tokens_month).toLocaleString("pt-BR")} tokens este mês</p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--tn-surface-3)]" role="meter" aria-label="Uso do orçamento" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
          <div className="h-full rounded-full bg-[var(--tn-text-muted)]" style={{ width: `${pct}%` }} />
        </div>
      </section>
      <section className="rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-5">
        <h2 className="font-semibold">Saúde do ambiente <span className="text-sm font-normal text-[var(--tn-text-muted)]">— {ok} de {checks.length} verificações aprovadas</span></h2>
        <ul className="mt-4 divide-y divide-[var(--tn-border)]">
          {checks.map((c) => (
            <li key={c.id} className="flex gap-3 py-3">
              {c.ok ? <CircleCheck size={18} className="mt-0.5 shrink-0 text-[var(--tn-success)]" aria-hidden /> : <CircleAlert size={18} className="mt-0.5 shrink-0 text-[var(--tn-warning)]" aria-hidden />}
              <div>
                <p className="font-medium">{c.label} <span className="text-sm font-normal text-[var(--tn-text-muted)]">— {c.ok ? "OK" : "pendente"}</span></p>
                <p className="text-sm text-[var(--tn-text-muted)]">{c.detail}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-[var(--tn-text-subtle)]">Também disponível em <a href="/api/health" className="underline">/api/health</a> (JSON).</p>
      </section>
    </div>
  );
}

async function AiTab({ ctx, canManage }: { ctx: Ctx; canManage: boolean }) {
  const creds = await withContext(ctx, listCredentials);
  return (
    <div className="max-w-3xl">
      <h2 className="text-lg font-semibold">Chave da API da Anthropic</h2>
      <p className="mt-1 text-sm text-[var(--tn-text-muted)]">A chave é cifrada no servidor (AES-256-GCM, envelope) e nunca volta ao navegador: depois de salva, só o final dela aparece aqui.</p>
      <CredentialsPanel canManage={canManage}
        credentials={creds.map((c) => ({ id: c.id, label: c.label, keyHint: c.keyHint, status: c.status, revoked: !!c.revokedAt,
          createdAt: c.createdAt.toISOString(), lastValidatedAt: c.lastValidatedAt?.toISOString() ?? null, lastError: c.lastError }))} />
    </div>
  );
}

const ROLES: PanelRole[] = ["super_admin", "admin", "editor", "viewer"];

async function UsersTab({ me, selected }: { me: { id: string; role: PanelRole }; selected?: string }) {
  // users/sessions não têm RLS (só o servidor acessa); a permissão admin.access já foi exigida pela página
  const users = await asSystem((tx) => tx<{ id: string; email: string; display_name: string; role: PanelRole; status: "active" | "blocked"; created_at: Date; last_login_at: Date | null; active_sessions: number }[]>`
    select u.id, u.email, u.display_name, u.role, u.status, u.created_at, u.last_login_at,
      (select count(*)::int from sessions s where s.user_id = u.id and s.revoked_at is null and s.expires_at > now()) as active_sessions
    from users u order by u.created_at limit 500`);
  // Quem pode mexer em quem é a mesma regra do servidor (canAssignRole); a tela só esconde o que o servidor recusaria.
  const canManage = can(me.role, "admin.users");
  const assignable = ROLES.filter((r) => canAssignRole(me.role, r));
  const manageable = (u: { id: string; role: PanelRole }) => canManage && u.id !== me.id && canAssignRole(me.role, u.role);
  const chosen = users.find((u) => u.id === selected && manageable(u));
  return (
    <>
      <div className="overflow-x-auto rounded-[10px] border border-[var(--tn-border)]">
        <table className="w-full text-sm">
          <thead className="bg-[var(--tn-surface-1)] text-left text-xs text-[var(--tn-text-muted)]">
            <tr><th className="px-4 py-2.5 font-medium">Nome</th><th className="px-4 py-2.5 font-medium">E-mail</th><th className="px-4 py-2.5 font-medium">Papel</th><th className="px-4 py-2.5 font-medium">Situação</th><th className="px-4 py-2.5 font-medium">Sessões</th><th className="px-4 py-2.5 font-medium">Último acesso</th>{canManage && <th className="px-4 py-2.5 font-medium">Ações</th>}</tr>
          </thead>
          <tbody className="divide-y divide-[var(--tn-border)]">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-2.5 font-medium">{u.display_name}</td>
                <td className="px-4 py-2.5 text-[var(--tn-text-muted)]">{u.email}</td>
                <td className="px-4 py-2.5">{ROLE[u.role] ?? u.role}</td>
                <td className="px-4 py-2.5">{u.status === "active" ? "✓ Ativo" : "⊘ Bloqueado"}</td>
                <td className="px-4 py-2.5 font-mono">{u.active_sessions}</td>
                <td className="px-4 py-2.5 text-[var(--tn-text-muted)]">{d(u.last_login_at)}</td>
                {canManage && (
                  <td className="px-4 py-2.5">
                    {u.id === me.id ? <span className="text-[var(--tn-text-muted)]">Você</span>
                      : !manageable(u) ? <span className="text-[var(--tn-text-muted)]">Sem permissão</span>
                      : chosen?.id === u.id ? <span className="font-semibold">Gerenciando</span>
                      : <Link href={`/admin?tab=users&user=${u.id}`} aria-label={`Gerenciar ${u.display_name}`} className="inline-block py-1 text-[var(--tn-accent)] underline">Gerenciar</Link>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {chosen && (
        <ManageUser key={chosen.id} assignable={assignable}
          user={{ id: chosen.id, displayName: chosen.display_name, email: chosen.email, role: chosen.role, status: chosen.status, activeSessions: chosen.active_sessions }} />
      )}
      {canManage && <NewUser assignable={assignable} />}
    </>
  );
}

/** O mesmo arredondamento do Studio: o texto nunca promete mais tempo do que o ambiente dá. */
const limitText = (seconds: number) => (seconds >= 60 ? `cerca de ${Math.floor(seconds / 60)} min` : "menos de 1 min");

async function ProfilesTab({ ctx }: { ctx: Ctx }) {
  const { profiles, models, defaultProfile } = await withContext(ctx, async (tx) => ({
    ...(await listProfilesForAdmin(tx)), defaultProfile: (await getAiSettings(tx)).defaultProfile,
  }));
  const limit = callTimeLimitSeconds();
  const blocker = generationBlocker(profiles);
  return (
    <div>
      <div className="max-w-3xl">
        <h2 className="text-lg font-semibold">Perfis de geração</h2>
        <p className="mt-1 text-sm text-[var(--tn-text-muted)]">
          Cada perfil define o modelo, o esforço de raciocínio e o limite de tokens de saída de cada chamada ao modelo; uma geração pode fazer mais de uma chamada. No Studio, quem gera escolhe entre os perfis habilitados, e o perfil padrão, quando habilitado, já vem selecionado. Esforço maior consome mais tokens e leva mais tempo. Quando uma chamada atinge o limite de tokens, a geração falha depois de já ter consumido créditos.
          {limit !== null && ` Neste ambiente uma geração tem ${limitText(limit)} para terminar. Se passar disso ela é interrompida, e o que já foi processado também consome créditos.`}
        </p>
        {/* A região existe sempre: um leitor de tela só anuncia o aviso que surge depois de um salvamento se ela já estava na página. */}
        <div role="status">
          {blocker !== "none" && (
            <div className="mt-4 flex gap-3 rounded-lg border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-4">
              <CircleAlert size={18} className="mt-0.5 shrink-0 text-[var(--tn-warning)]" aria-hidden />
              <div>
                <p className="font-medium">Geração indisponível</p>
                <p className="text-sm text-[var(--tn-text-muted)]">
                  {blocker === "no-profiles"
                    ? "Nenhum perfil de geração está cadastrado, por isso não é possível gerar agora. Os perfis iniciais são criados pela carga de dados de referência (comando npm run db:seed)."
                    : "Nenhum perfil de geração está habilitado, por isso não é possível gerar agora. Habilite pelo menos um perfil abaixo."}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
      <ul className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {profiles.map((p) => (
          <li key={p.id} className="rounded-lg border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-5">
            <ProfileEditor profile={p} models={models} isDefault={p.id === defaultProfile} othersEnabled={profiles.some((q) => q.id !== p.id && q.enabled)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

async function AuditTab({ ctx }: { ctx: Ctx }) {
  const rows = await withContext(ctx, (tx) => tx<{ id: string; action: string; target_type: string | null; actor: string | null; created_at: Date }[]>`
    select a.id, a.action, a.target_type, u.email as actor, a.created_at from audit_logs a left join users u on u.id = a.actor_id order by a.id desc limit 100`);
  return (
    <div className="overflow-x-auto rounded-[10px] border border-[var(--tn-border)]">
      <table className="w-full text-sm">
        <thead className="bg-[var(--tn-surface-1)] text-left text-xs text-[var(--tn-text-muted)]">
          <tr><th className="px-4 py-2.5 font-medium">Quando</th><th className="px-4 py-2.5 font-medium">Ação</th><th className="px-4 py-2.5 font-medium">Alvo</th><th className="px-4 py-2.5 font-medium">Autor</th></tr>
        </thead>
        <tbody className="divide-y divide-[var(--tn-border)]">
          {rows.map((r) => (
            <tr key={r.id}><td className="px-4 py-2 text-[var(--tn-text-muted)]">{d(r.created_at)}</td><td className="px-4 py-2 font-mono text-xs">{r.action}</td><td className="px-4 py-2">{r.target_type ?? "—"}</td><td className="px-4 py-2 text-[var(--tn-text-muted)]">{r.actor ?? "sistema"}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
