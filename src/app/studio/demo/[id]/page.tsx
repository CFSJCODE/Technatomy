import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { Studio } from "@/components/studio/studio";
import { demoScene } from "@/lib/catalog";
import { getCurrentUser } from "@/server/auth/current";
import { can } from "@/server/auth/rbac";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const s = demoScene((await params).id);
  return { title: s ? `${s.title} — Studio · Technatomy` : "Studio · Technatomy" };
}

export default async function DemoStudio({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ focus?: string }> }) {
  const scene = demoScene((await params).id);
  if (!scene) notFound();
  const { focus } = await searchParams;
  const user = await getCurrentUser();
  return (
    <AppShell fullBleed>
      <Studio scene={scene} canGenerate={!!user && can(user.role, "project.generate")} signedIn={!!user} focusId={focus ?? null} />
    </AppShell>
  );
}
