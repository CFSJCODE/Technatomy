import Link from "next/link";
import { Search } from "lucide-react";
import { AppShell, PageHeader } from "@/components/shell/app-shell";
import { SceneThumbnail } from "@/components/scene/thumbnail";
import { demoScenes, DOMAIN_LABEL, REPRESENTATION_LABEL, sceneStats } from "@/lib/catalog";
import { getCurrentUser } from "@/server/auth/current";
import { withContext } from "@/server/db";

export const metadata = { title: "Explorer · Technatomy" };

interface PublicProject { id: string; title: string; description: string; domain: string | null; updated_at: Date; scene_id: string | null }

export default async function Explorer({ searchParams }: { searchParams: Promise<{ q?: string; d?: string }> }) {
  const { q = "", d = "" } = await searchParams;
  const user = await getCurrentUser();
  const all = demoScenes();
  const term = q.trim().toLowerCase();
  const scenes = all.filter((s) => (!d || s.domain === d) && (!term || `${s.title} ${s.summary}`.toLowerCase().includes(term)));
  const demoIds = all.map((s) => s.id);
  let community: PublicProject[] = [];
  let communityError = false;
  try {
    const rows = await withContext({ userId: user?.id ?? null, role: user?.role ?? "anonymous" }, (tx) => tx<PublicProject[]>`
      select p.id, p.title, p.description, p.domain, p.updated_at, v.tsf->>'id' as scene_id
      from projects p left join scene_versions v on v.id = p.current_version_id
      where p.visibility = 'public' and p.deleted_at is null
      order by p.updated_at desc limit 60`);
    // as cenas curadas também existem como projetos-semente no banco: não repetir aqui
    community = rows.filter((p) => !p.scene_id || !demoIds.includes(p.scene_id)).slice(0, 24);
  } catch (e) {
    console.error("explorer: falha ao listar projetos públicos", e instanceof Error ? e.message : e);
    communityError = true;
  }
  const domains = [...new Set(all.map((s) => s.domain))];
  const chip = (value: string, label: string) => {
    const active = d === value;
    const href = `/explorer?${new URLSearchParams({ ...(q ? { q } : {}), ...(value ? { d: value } : {}) })}`;
    return <Link key={value || "all"} href={href} aria-current={active ? "true" : undefined}
      className={`rounded-full border px-3 py-1 text-xs ${active ? "border-[var(--tn-accent)] bg-[var(--tn-surface-3)] font-semibold" : "border-[var(--tn-border)] text-[var(--tn-text-muted)] hover:text-[var(--tn-text)]"}`}>{active && "✓ "}{label}</Link>;
  };
  return (
    <AppShell>
      <PageHeader eyebrow="Explorer" title="Galeria de tecnologias" description="Cenas curadas e projetos públicos. Abra qualquer uma no Studio para desmontar, animar e inspecionar." />
      <div className="px-4 py-6 md:px-8">
        <form className="flex flex-wrap items-center gap-3" action="/explorer">
          <label className="flex w-full max-w-sm items-center gap-2 rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-1)] px-3">
            <Search size={15} className="text-[var(--tn-text-subtle)]" />
            <input name="q" defaultValue={q} placeholder="Buscar por nome ou descrição" aria-label="Buscar" className="w-full bg-transparent py-2 text-sm outline-none" />
            {d && <input type="hidden" name="d" value={d} />}
          </label>
          <div className="flex flex-wrap gap-2">{chip("", "Todos")}{domains.map((x) => chip(x, DOMAIN_LABEL[x]))}</div>
        </form>

        <h2 className="mt-8 text-sm font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Cenas curadas ({scenes.length})</h2>
        {scenes.length === 0 && <p className="mt-4 text-[var(--tn-text-muted)]">Nada encontrado para esse filtro.</p>}
        <ul className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {scenes.map((s, i) => {
            const st = sceneStats(s);
            return (
              <li key={s.id} className="tn-rise" style={{ animationDelay: `${i * 60}ms` }}>
                <Link href={`/studio/demo/${s.id}`} className="group flex h-full flex-col overflow-hidden rounded-[12px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] hover:border-[var(--tn-accent)]">
                  <div className="aspect-[16/10] overflow-hidden border-b border-[var(--tn-border)] bg-[var(--tn-bg)]">
                    <SceneThumbnail sceneId={s.id} alt={`Prévia 3D: ${s.title}`} className="transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none" />
                  </div>
                  <div className="p-4">
                    <p className="text-xs text-[var(--tn-text-subtle)]">{DOMAIN_LABEL[s.domain]} · {REPRESENTATION_LABEL[s.representation]}</p>
                    <h3 className="mt-1 font-semibold leading-snug">{s.title}</h3>
                    <p className="mt-2 line-clamp-2 text-sm text-[var(--tn-text-muted)]">{s.summary}</p>
                    <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] text-[var(--tn-text-subtle)]">
                      <span>{st.components} componentes</span><span>{st.specs} specs</span><span>{st.animations} {st.animations === 1 ? "animação" : "animações"}</span><span>{st.references} ref.</span>
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>

        <h2 className="mt-12 text-sm font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Projetos públicos da comunidade</h2>
        {communityError ? (
          <p role="alert" className="mt-3 text-sm text-[var(--tn-warning)]">! Não foi possível carregar os projetos públicos agora (banco indisponível). As cenas curadas acima continuam funcionando.</p>
        ) : community.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--tn-text-muted)]">Ainda não há projetos públicos além das cenas curadas. Projetos que você marcar como públicos aparecem aqui.</p>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {community.map((p) => (
              <li key={p.id}>
                <Link href={`/studio/p/${p.id}`} className="block rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-4 hover:border-[var(--tn-accent)]">
                  <h3 className="font-semibold">{p.title}</h3>
                  <p className="mt-1 line-clamp-2 text-sm text-[var(--tn-text-muted)]">{p.description || "Sem descrição."}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
