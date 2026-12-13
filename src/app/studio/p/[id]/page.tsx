import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { Studio } from "@/components/studio/studio";
import { getCurrentUser } from "@/server/auth/current";
import { can } from "@/server/auth/rbac";
import { withContext } from "@/server/db";
import { TechnatomyScene } from "@/scene/schema";
import { getGenerationOptions } from "@/server/ai/options";

export const metadata = { title: "Studio · Technatomy" };

export default async function ProjectStudio({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  // Projeto público abre sem login; a RLS decide o que cada contexto enxerga (visitante = só visibility 'public').
  const user = await getCurrentUser();
  const data = await withContext({ userId: user?.id ?? null, role: user?.role ?? "anonymous" }, async (tx) => {
    const [p] = await tx<{ id: string; title: string; mine: boolean; current_version_id: string | null }[]>`
      select id, title, coalesce(owner_id = ${user?.id ?? null}::uuid, false) as mine, current_version_id from projects where id = ${id} and deleted_at is null`;
    if (!p) return null;
    const [v] = p.current_version_id ? await tx<{ tsf: unknown }[]>`select tsf from scene_versions where id = ${p.current_version_id}` : [];
    // as opções de geração só interessam a quem pode gerar neste projeto
    const generation = p.mine && user && can(user.role, "project.generate") ? await getGenerationOptions(tx) : null;
    return { p, tsf: v?.tsf ?? null, generation };
  });
  if (!data) {
    // sem sessão, um projeto privado e um inexistente são indistinguíveis: o login resolve o primeiro caso
    if (!user) redirect(`/login?next=${encodeURIComponent(`/studio/p/${id}`)}`);
    notFound();
  }
  // a versão salva já foi validada na escrita; revalidamos na leitura (defesa em profundidade)
  const parsed = data.tsf ? TechnatomyScene.safeParse(data.tsf) : null;
  return (
    <AppShell fullBleed>
      <Studio scene={parsed?.success ? parsed.data : null} project={{ id: data.p.id, title: data.p.title, mine: data.p.mine }}
        canGenerate={!!user && can(user.role, "project.generate")} signedIn={!!user} generation={data.generation} />
    </AppShell>
  );
}
