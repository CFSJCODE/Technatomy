"use client";
/** Gestão do projeto dentro do Studio: nome, visibilidade, histórico de versões e exclusão. */
import { useCallback, useEffect, useState } from "react";
import { Globe, Lock, History, Trash2, Loader2, CircleAlert, Check } from "lucide-react";
import { api } from "@/components/api";

interface Detail {
  project: { id: string; title: string; description: string; visibility: "private" | "workspace" | "public"; current_version_id: string | null; mine: boolean };
  versions: { id: string; version: number; source: string; message: string; created_at: string }[];
}
const SOURCE: Record<string, string> = { curated: "curada", ai: "gerada por IA", manual: "manual", import: "importada" };
const fmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

export function ProjectPanel({ projectId, onTitle }: { projectId: string; onTitle: (t: string) => void }) {
  const [data, setData] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    const r = await api<Detail>(`/api/projects/${projectId}`);
    if (!r.ok) { setErr(r.data.message ?? "Não foi possível carregar o projeto."); return; }
    setData(r.data); setTitle(r.data.project.title); setDescription(r.data.project.description);
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  const patch = async (key: string, body: Record<string, unknown>) => {
    setBusy(key); setErr(null); setSaved(false);
    const r = await api(`/api/projects/${projectId}`, { method: "PATCH", body });
    setBusy(null);
    if (!r.ok) { setErr(r.data.message ?? "A alteração não foi salva."); return false; }
    return true;
  };

  if (err && !data) return <p role="alert" className="flex gap-2 text-sm"><CircleAlert size={16} className="shrink-0 text-[var(--tn-danger)]" />{err}</p>;
  if (!data) return <p className="flex items-center gap-2 text-sm text-[var(--tn-text-muted)]"><Loader2 size={14} className="animate-spin motion-reduce:animate-none" />Carregando…</p>;
  const { project, versions } = data;
  const isPublic = project.visibility === "public";

  return (
    <div className="space-y-6 text-sm">
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await patch("meta", { title, description })) { onTitle(title); setSaved(true); await load(); } }}>
        <label className="block"><span className="text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Título</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={160}
            className="mt-1 w-full rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-2.5 py-2 outline-none focus:border-[var(--tn-focus)]" />
        </label>
        <label className="block"><span className="text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Descrição</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={2000}
            className="mt-1 w-full resize-y rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-2.5 py-2 outline-none focus:border-[var(--tn-focus)]" />
        </label>
        <div className="flex items-center gap-3">
          <button disabled={busy === "meta"} className="rounded-md border border-[var(--tn-border-input)] px-3 py-1.5 hover:border-[var(--tn-accent)] disabled:opacity-50">Salvar</button>
          {saved && <span role="status" className="flex items-center gap-1 text-xs text-[var(--tn-text-muted)]"><Check size={13} className="text-[var(--tn-success)]" />Salvo</span>}
        </div>
      </form>

      <fieldset>
        <legend className="text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Visibilidade</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {([["private", "Privado", Lock, "Só você vê."], ["public", "Público", Globe, "Aparece no Explorer."]] as const).map(([v, label, Icon, hint]) => {
            const active = (v === "public") === isPublic;
            return (
              <button key={v} type="button" aria-pressed={active} disabled={busy === "vis"}
                onClick={async () => { if (!active && await patch("vis", { visibility: v })) await load(); }}
                className={`rounded-md border p-2.5 text-left ${active ? "border-[var(--tn-accent)] bg-[var(--tn-surface-3)]" : "border-[var(--tn-border)] hover:border-[var(--tn-border-input)]"}`}>
                <span className="flex items-center gap-1.5 font-medium"><Icon size={14} />{label}{active && <Check size={13} className="ml-auto text-[var(--tn-accent)]" />}</span>
                <span className="mt-0.5 block text-xs text-[var(--tn-text-muted)]">{hint}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <section>
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]"><History size={13} />Versões ({versions.length})</h3>
        {versions.length === 0 ? <p className="mt-2 text-[var(--tn-text-muted)]">Nenhuma versão ainda. Gere a primeira cena na aba Assistente.</p> : (
          <ol className="mt-2 space-y-1.5">
            {versions.map((v) => {
              const current = v.id === project.current_version_id;
              return (
                <li key={v.id} className={`flex items-center gap-2 rounded-md border px-2.5 py-2 ${current ? "border-[var(--tn-accent)]" : "border-[var(--tn-border)]"}`}>
                  <span className="font-mono text-xs">v{v.version}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{v.message || SOURCE[v.source] || v.source}</span>
                    <span className="block text-xs text-[var(--tn-text-subtle)]">{SOURCE[v.source] ?? v.source} · {fmt.format(new Date(v.created_at))}</span>
                  </span>
                  {current ? <span className="text-xs font-semibold text-[var(--tn-accent)]">atual</span> : (
                    <button disabled={busy === v.id} onClick={async () => { if (await patch(v.id, { currentVersionId: v.id })) location.reload(); }}
                      className="rounded border border-[var(--tn-border-input)] px-2 py-0.5 text-xs hover:border-[var(--tn-accent)] disabled:opacity-50">Restaurar</button>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {err && <p role="alert" className="flex gap-2 rounded-md border border-[var(--tn-danger)] p-2.5"><CircleAlert size={16} className="shrink-0 text-[var(--tn-danger)]" />{err}</p>}

      <section className="border-t border-[var(--tn-border)] pt-4">
        {!confirmDelete ? (
          <button onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 text-xs text-[var(--tn-text-muted)] hover:text-[var(--tn-danger)]"><Trash2 size={13} />Excluir projeto…</button>
        ) : (
          <div className="rounded-md border border-[var(--tn-danger)] p-3">
            <p>Excluir “{project.title}”? O projeto sai da sua lista e do Explorer.</p>
            <div className="mt-2 flex gap-2">
              <button disabled={busy === "del"} onClick={async () => {
                setBusy("del");
                const r = await api(`/api/projects/${projectId}`, { method: "DELETE" });
                if (r.ok) location.assign("/dashboard"); else { setBusy(null); setErr(r.data.message ?? "Não foi possível excluir."); }
              }} className="rounded-md bg-[var(--tn-danger)] px-3 py-1.5 text-xs font-semibold text-[var(--tn-on-accent)] disabled:opacity-50">Excluir</button>
              <button onClick={() => setConfirmDelete(false)} className="rounded-md px-3 py-1.5 text-xs text-[var(--tn-text-muted)] hover:text-[var(--tn-text)]">Cancelar</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
