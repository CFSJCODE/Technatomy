import { redirect } from "next/navigation";
import { asSystem } from "@/server/db";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const configured = await asSystem(async (tx) => {
    const [c] = await tx<{ n: number }[]>`select count(*)::int as n from users`;
    return c!.n > 0;
  });
  if (configured) redirect("/");
  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <h1 className="text-3xl font-semibold">Configuração inicial</h1>
      <p className="mt-2 text-[var(--tn-text-muted)]">
        Crie o Super Administrador do Technatomy. Esta página só funciona uma vez, enquanto não existe nenhum usuário.
      </p>
      <SetupForm />
    </main>
  );
}
