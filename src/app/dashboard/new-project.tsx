"use client";
import { useState } from "react";
import { Plus, Loader2 } from "lucide-react";
import { api } from "@/components/api";

export function NewProject({ allowed }: { allowed: boolean }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!allowed) return <p className="text-xs text-[var(--tn-text-subtle)]">Seu papel (leitor) não cria projetos.</p>;
  if (!open) return (
    <button onClick={() => setOpen(true)} className="flex items-center gap-2 rounded-md bg-[var(--tn-accent)] px-3.5 py-2 text-sm font-medium text-[var(--tn-on-accent)]"><Plus size={16} />Novo projeto</button>
  );
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    const r = await api<{ id: string }>("/api/projects", { body: { title, description } });
    if (!r.ok) { setBusy(false); setErr(r.data.message ?? "Não foi possível criar o projeto."); return; }
    location.assign(`/studio/p/${r.data.id}`);
  };
  return (
    <form onSubmit={submit} className="w-full max-w-md space-y-3 rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-4">
      <label className="block text-sm">Título
        <input required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Servo motor SG90 em corte"
          className="mt-1 w-full rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-2.5 py-2 outline-none focus:border-[var(--tn-focus)]" />
      </label>
      <label className="block text-sm">Descrição <span className="text-[var(--tn-text-subtle)]">(opcional)</span>
        <textarea maxLength={2000} rows={2} value={description} onChange={(e) => setDescription(e.target.value)}
          className="mt-1 w-full rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-2.5 py-2 outline-none focus:border-[var(--tn-focus)]" />
      </label>
      {err && <p role="alert" className="text-sm text-[var(--tn-danger)]">! {err}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="flex items-center gap-2 rounded-md bg-[var(--tn-accent)] px-3.5 py-2 text-sm font-medium text-[var(--tn-on-accent)] disabled:opacity-50">
          {busy && <Loader2 size={14} className="animate-spin motion-reduce:animate-none" />}Criar e abrir no Studio
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-md px-3 py-2 text-sm text-[var(--tn-text-muted)] hover:text-[var(--tn-text)]">Cancelar</button>
      </div>
    </form>
  );
}
