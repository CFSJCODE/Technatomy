import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current";
import { LoginForm } from "./login-form";
import { Wordmark } from "@/components/brand";
import { safeNextPath } from "@/lib/safe-next";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const safeNext = safeNextPath(next);
  if (await getCurrentUser()) redirect(safeNext);
  return (
    <main className="tn-grid-bg flex min-h-dvh items-center justify-center px-6">
      <div className="w-full max-w-sm rounded-[14px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-8">
        <a href="/" aria-label="Technatomy — início"><Wordmark className="text-sm" /></a>
        <h1 className="mt-6 text-2xl font-semibold">Entrar</h1>
        <p className="mt-1 text-sm text-[var(--tn-text-muted)]">Explore. Disassemble. Understand.</p>
        <LoginForm next={safeNext} />
        <p className="mt-6 text-center text-xs text-[var(--tn-text-subtle)]">Sem conta? Explore as <a href="/explorer" className="underline">cenas públicas</a> sem entrar.</p>
      </div>
    </main>
  );
}
