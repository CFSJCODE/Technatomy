import Link from "next/link";
import { runHealthChecks } from "@/server/health";

export const dynamic = "force-dynamic";

/** Página inicial provisória: status real do ambiente (até as telas aprovadas no Figma existirem). */
export default async function Home() {
  const checks = await runHealthChecks();
  const ready = checks.filter((c) => c.ok).length;
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <p className="text-sm uppercase tracking-widest text-[var(--tn-accent)]">The Anatomy of Technology</p>
      <h1 className="mt-2 text-4xl font-semibold">Technatomy</h1>
      <p className="mt-2 text-[var(--tn-text-muted)]">Explore. Disassemble. Understand.</p>

      <section aria-labelledby="status" className="mt-10 rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-6">
        <h2 id="status" className="text-lg font-semibold">Status do ambiente</h2>
        <p className="mt-1 text-sm text-[var(--tn-text-muted)]">{ready} de {checks.length} verificações aprovadas. Versão de desenvolvimento.</p>
        <ul className="mt-4 space-y-3">
          {checks.map((c) => (
            <li key={c.id} className="flex gap-3">
              <span aria-hidden className={c.ok ? "text-[var(--tn-success)]" : "text-[var(--tn-warning)]"}>{c.ok ? "✓" : "!"}</span>
              <div>
                <p className="font-medium">{c.label} <span className="text-sm font-normal text-[var(--tn-text-muted)]">— {c.ok ? "OK" : "pendente"}</span></p>
                <p className="text-sm text-[var(--tn-text-muted)]">{c.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <nav className="mt-8 flex gap-4">
        <Link href="/lab/viewer" className="rounded-[6px] bg-[var(--tn-accent)] px-4 py-2 font-medium text-[var(--tn-on-accent)]">Abrir o visualizador 3D</Link>
        <a href="/admin" className="rounded-[6px] border border-[var(--tn-border-input)] px-4 py-2">Control Center</a>
        <a href="/api/health" className="rounded-[6px] border border-[var(--tn-border-input)] px-4 py-2">Status em JSON</a>
      </nav>
    </main>
  );
}
