import Link from "next/link";
import { Search, ArrowUpRight } from "lucide-react";
import { AppShell, PageHeader } from "@/components/shell/app-shell";
import { NatureBadgeStatic } from "@/components/scene/nature-badge";
import { atlasEntries, CATEGORY_LABEL } from "@/lib/catalog";
import type { Component } from "@/scene/schema";

export const metadata = { title: "Atlas · Technatomy" };

export default async function Atlas({ searchParams }: { searchParams: Promise<{ q?: string; c?: string }> }) {
  const { q = "", c = "" } = await searchParams;
  const all = atlasEntries();
  const term = q.trim().toLowerCase();
  const entries = all.filter((e) => (!c || e.category === c) && (!term || `${e.name} ${e.function} ${e.sceneTitle}`.toLowerCase().includes(term)));
  const cats = [...new Set(all.map((e) => e.category))].sort((a, b) => CATEGORY_LABEL[a].localeCompare(CATEGORY_LABEL[b], "pt-BR"));
  const groups = new Map<Component["category"], typeof entries>();
  for (const e of entries) groups.set(e.category, [...(groups.get(e.category) ?? []), e]);
  const chip = (value: string, label: string, n?: number) => {
    const active = c === value;
    return <Link key={value || "all"} href={`/atlas?${new URLSearchParams({ ...(q ? { q } : {}), ...(value ? { c: value } : {}) })}`} aria-current={active ? "true" : undefined}
      className={`rounded-full border px-3 py-1 text-xs ${active ? "border-[var(--tn-accent)] bg-[var(--tn-surface-3)] font-semibold" : "border-[var(--tn-border)] text-[var(--tn-text-muted)] hover:text-[var(--tn-text)]"}`}>
      {active && "✓ "}{label}{n !== undefined && <span className="text-[var(--tn-text-subtle)]"> {n}</span>}</Link>;
  };
  return (
    <AppShell>
      <PageHeader eyebrow="Atlas" title="Atlas de peças e conceitos" description={`${all.length} peças catalogadas a partir das cenas curadas. Cada entrada abre a peça destacada no Studio, no contexto da máquina.`} />
      <div className="px-4 py-6 md:px-8">
        <form action="/atlas" className="flex flex-wrap items-center gap-3">
          <label className="flex w-full max-w-sm items-center gap-2 rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-1)] px-3">
            <Search size={15} className="text-[var(--tn-text-subtle)]" />
            <input name="q" defaultValue={q} placeholder="Buscar peça, função ou máquina" aria-label="Buscar no Atlas" className="w-full bg-transparent py-2 text-sm outline-none" />
            {c && <input type="hidden" name="c" value={c} />}
          </label>
          <div className="flex flex-wrap gap-2">{chip("", "Todas", all.length)}{cats.map((x) => chip(x, CATEGORY_LABEL[x], all.filter((e) => e.category === x).length))}</div>
        </form>
        {entries.length === 0 && <p className="mt-8 text-[var(--tn-text-muted)]">Nenhuma peça encontrada.</p>}
        {[...groups].map(([cat, list]) => (
          <section key={cat} className="mt-8">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">{CATEGORY_LABEL[cat]} <span className="text-[var(--tn-text-subtle)]">({list.length})</span></h2>
            <ul className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {list.map((e) => (
                <li key={e.key}>
                  <Link href={`/studio/demo/${e.sceneId}?focus=${encodeURIComponent(e.componentId)}`}
                    className="group flex h-full flex-col rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-4 hover:border-[var(--tn-accent)]">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold leading-snug">{e.name}</h3>
                      <ArrowUpRight size={15} className="shrink-0 text-[var(--tn-text-subtle)] group-hover:text-[var(--tn-accent)]" />
                    </div>
                    <p className="mt-1.5 line-clamp-3 flex-1 text-sm text-[var(--tn-text-muted)]">{e.function || "—"}</p>
                    {e.specs.length > 0 && (
                      <ul className="mt-3 flex flex-wrap gap-1.5">
                        {e.specs.slice(0, 3).map((s, i) => (
                          <li key={i} className="flex items-center gap-1 rounded-md bg-[var(--tn-surface-2)] px-2 py-0.5 text-[11px]">
                            <span className="text-[var(--tn-text-muted)]">{s.key}:</span><span className="font-mono">{String(s.value)}{s.unit ? ` ${s.unit}` : ""}</span><NatureBadgeStatic nature={s.nature} />
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-3 truncate text-xs text-[var(--tn-text-subtle)]">{e.count > 1 && <span className="font-mono text-[var(--tn-text-muted)]">{e.count}× · </span>}em {e.sceneTitle}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </AppShell>
  );
}
