import Link from "next/link";
import { Compass, Home } from "lucide-react";
import { Wordmark } from "@/components/brand";

export const metadata = { title: "Página não encontrada · Technatomy" };

/**
 * 404 da aplicação. A página padrão do Next usa estilos inline, que a CSP com nonce bloqueia; esta usa só classes.
 * Não consulta banco nem sessão: precisa abrir mesmo com a infraestrutura fora do ar.
 */
export default function NotFound() {
  return (
    <main id="conteudo" className="flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      <Wordmark className="text-sm" />
      <p className="mt-10 font-mono text-sm text-[var(--tn-accent)]">Erro 404</p>
      <h1 className="mt-2 text-3xl font-semibold">Esta peça não está no conjunto</h1>
      <p className="mt-3 max-w-md text-[var(--tn-text-muted)]">
        O endereço não existe ou a cena foi removida. Se você chegou aqui por um link de projeto, ele pode ser privado ou ter sido excluído.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/explorer" className="flex items-center gap-2 rounded-md bg-[var(--tn-accent)] px-4 py-2.5 font-medium text-[var(--tn-on-accent)]">
          <Compass size={16} /> Abrir o Explorer
        </Link>
        <Link href="/" className="flex items-center gap-2 rounded-md border border-[var(--tn-border-input)] px-4 py-2.5 hover:bg-[var(--tn-surface-2)]">
          <Home size={16} /> Página inicial
        </Link>
      </div>
    </main>
  );
}
