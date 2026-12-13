import { NextResponse } from "next/server";
import { runHealthChecks } from "@/server/health";
import { getCurrentUser } from "@/server/auth/current";
import { can } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

/**
 * Público: o veredito de cada item (o bastante para um monitor de disponibilidade e para diagnosticar a
 * primeira configuração, quando ainda não existe ninguém para fazer login) e o commit em execução.
 *
 * O texto de detalhe descreve a configuração do ambiente (mensagem de erro do banco, migração pendente,
 * situação da chave de IA), então só vai para quem administra.
 */
export async function GET() {
  const checks = await runHealthChecks();
  const ok = checks.every((c) => c.ok);
  // sem banco não há sessão para resolver: quem chama é tratado como visitante
  const user = await getCurrentUser().catch(() => null);
  const detailed = !!user && can(user.role, "admin.access");
  return NextResponse.json(
    { ok, checks: detailed ? checks : checks.map(({ id, label, ok }) => ({ id, label, ok })), commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
