import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (await getCurrentUser()) redirect(safeNext);
  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <h1 className="text-3xl font-semibold">Entrar</h1>
      <p className="mt-2 text-[var(--tn-text-muted)]">Technatomy — Explore. Disassemble. Understand.</p>
      <LoginForm next={safeNext} />
    </main>
  );
}
