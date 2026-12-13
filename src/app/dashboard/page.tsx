import Link from "next/link";
import { FolderOpen, Globe, Lock, Sparkles, History, Box } from "lucide-react";
import { AppShell, PageHeader } from "@/components/shell/app-shell";
import { requirePageUser } from "@/server/auth/current";
import { can } from "@/server/auth/rbac";
import { withContext } from "@/server/db";
import { demoScenes, DOMAIN_LABEL } from "@/lib/catalog";
import { NewProject } from "./new-project";

export const metadata = { title: "Projetos · Technatomy" };

interface Row { id: string; title: string; description: string; visibility: string; updated_at: Date; current_version: number | null; versions: number; last_job_status: string | null }
interface JobRow { id: string; status: string; prompt: string; created_at: Date; project_id: string; title: string }

const JOB: Record<string, string> = { queued: "na fila", running: "gerando", succeeded: "concluída", failed: "falhou", cancelled: "cancelada" };
const fmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export default async function Dashboard() {
  const user = await requirePageUser(undefined, "/dashboard");
  const { projects, jobs } = await withContext({ userId: user.id, role: user.role }, async (tx) => ({
    projects: await tx<Row[]>`
      select p.id, p.title, p.description, p.visibility, p.updated_at, v.version as current_version,
        (select count(*)::int from scene_versions s where s.project_id = p.id) as versions,
        (select status from generation_jobs j where j.project_id = p.id order by created_at desc limit 1) as last_job_status
      from projects p left join scene_versions v on v.id = p.current_version_id
      where p.owner_id = ${user.id} and p.deleted_at is null order by p.updated_at desc limit 100`,
    jobs: await tx<JobRow[]>`
      select j.id, j.status, j.prompt, j.created_at, j.project_id, p.title from generation_jobs j join projects p on p.id = j.project_id
      where j.user_id = ${user.id} order by j.created_at desc limit 6`,
  }));
  const totalVersions = projects.reduce((n, p) => n + p.versions, 0);
  return (
    <AppShell>
      <PageHeader eyebrow="Projetos" title={`Olá, ${user.displayName.split(" ")[0]}`} description="Seus projetos, versões e gerações recentes." actions={<NewProject allowed={can(user.role, "project.create")} />} />
      <div className="grid grid-cols-1 gap-8 px-4 py-6 md:px-8 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <dl className="grid grid-cols-3 gap-3">
            {[["Projetos", projects.length, FolderOpen], ["Versões de cena", totalVersions, History], ["Gerações", jobs.length, Sparkles]].map(([l, v, Icon]) => {
              const I = Icon as typeof Box;
              return (
                <div key={l as string} className="rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-4">
                  <dt className="flex items-center gap-2 text-xs text-[var(--tn-text-muted)]"><I size={14} />{l as string}</dt>
                  <dd className="mt-1 font-mono text-2xl">{v as number}</dd>
                </div>
              );
            })}
          </dl>
          <h2 className="mt-8 text-sm font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Meus projetos</h2>
          {projects.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--tn-text-muted)]">Nenhum projeto ainda. Crie um e descreva o objeto ao Assistente de IA no Studio.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--tn-border)] overflow-hidden rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)]">
              {projects.map((p) => (
                <li key={p.id}>
                  <Link href={`/studio/p/${p.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-[var(--tn-surface-2)]">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{p.title}</p>
                      <p className="truncate text-sm text-[var(--tn-text-muted)]">{p.description || "Sem descrição"}</p>
                    </div>
                    <span className="hidden items-center gap-1 text-xs text-[var(--tn-text-muted)] sm:flex">
                      {p.visibility === "public" ? <><Globe size={13} />Público</> : <><Lock size={13} />Privado</>}
                    </span>
                    <span className="w-16 text-right font-mono text-xs text-[var(--tn-text-muted)]">{p.current_version ? `v${p.current_version}` : "sem cena"}</span>
                    <span className="hidden w-32 text-right text-xs text-[var(--tn-text-subtle)] md:block">{fmt.format(p.updated_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <aside className="space-y-6">
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Gerações recentes</h2>
            {jobs.length === 0 ? <p className="mt-2 text-sm text-[var(--tn-text-muted)]">Nenhuma geração ainda.</p> : (
              <ul className="mt-2 space-y-2">
                {jobs.map((j) => (
                  <li key={j.id} className="rounded-md border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-3 text-sm">
                    <p className="flex justify-between gap-2"><Link href={`/studio/p/${j.project_id}`} className="truncate font-medium hover:underline">{j.title}</Link><span className="shrink-0 text-xs text-[var(--tn-text-muted)]">{JOB[j.status] ?? j.status}</span></p>
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--tn-text-muted)]">{j.prompt}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Cenas de referência</h2>
            <ul className="mt-2 space-y-2">
              {demoScenes().map((s) => (
                <li key={s.id}><Link href={`/studio/demo/${s.id}`} className="block rounded-md border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-3 text-sm hover:border-[var(--tn-accent)]">
                  <span className="text-xs text-[var(--tn-text-subtle)]">{DOMAIN_LABEL[s.domain]}</span><br />{s.title}</Link></li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </AppShell>
  );
}
