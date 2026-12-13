"use client";
import { useEffect } from "react";
import Link from "next/link";
import { RotateCcw, Home } from "lucide-react";
import { Wordmark } from "@/components/brand";

/**
 * Limite de erro das rotas. Mostra só o identificador (digest) que o servidor registrou: a mensagem original pode
 * conter detalhes internos e fica nos logs, não na tela.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main id="conteudo" className="flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      <Wordmark className="text-sm" />
      <p role="alert" className="mt-10 font-mono text-sm text-[var(--tn-danger)]">Falha ao carregar</p>
      <h1 className="mt-2 text-3xl font-semibold">Algo quebrou nesta tela</h1>
      <p className="mt-3 max-w-md text-[var(--tn-text-muted)]">
        O erro foi registrado. Tente de novo; se persistir, confira o estado do ambiente no Control Center.
      </p>
      {error.digest && <p className="mt-3 font-mono text-xs text-[var(--tn-text-subtle)]">Referência: {error.digest}</p>}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="flex items-center gap-2 rounded-md bg-[var(--tn-accent)] px-4 py-2.5 font-medium text-[var(--tn-on-accent)]">
          <RotateCcw size={16} /> Tentar novamente
        </button>
        <Link href="/" className="flex items-center gap-2 rounded-md border border-[var(--tn-border-input)] px-4 py-2.5 hover:bg-[var(--tn-surface-2)]">
          <Home size={16} /> Página inicial
        </Link>
      </div>
    </main>
  );
}
