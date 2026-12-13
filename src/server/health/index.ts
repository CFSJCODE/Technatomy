export type Check = { id: string; label: string; ok: boolean; detail: string };

/**
 * Diagnóstico honesto do ambiente: cada item é verificado de verdade, nada é presumido.
 * Nunca devolve valores secretos — só se existem e se funcionam.
 */
export async function runHealthChecks(): Promise<Check[]> {
  const checks: Check[] = [];

  const mk = process.env.TECHNATOMY_MASTER_KEY;
  const mkOk = !!mk && Buffer.from(mk, "base64").length === 32;
  checks.push({ id: "master_key", label: "Chave mestra do cofre", ok: mkOk,
    detail: mkOk ? "Configurada (32 bytes)." : "TECHNATOMY_MASTER_KEY ausente ou inválida." });

  if (!process.env.DATABASE_URL) {
    checks.push({ id: "database", label: "Banco de dados", ok: false, detail: "DATABASE_URL não configurada." });
    checks.push({ id: "schema", label: "Esquema e RLS", ok: false, detail: "Depende do banco." });
    checks.push({ id: "admin", label: "Administrador inicial", ok: false, detail: "Depende do banco." });
    checks.push({ id: "ai_key", label: "Chave da Anthropic", ok: false, detail: "Depende do banco." });
    return checks;
  }

  try {
    const { asSystem } = await import("../db");
    const r = await asSystem(async (tx) => {
      const [t] = await tx`select count(*)::int as n from pg_tables where schemaname = 'public'`;
      const [f] = await tx`select count(*)::int as n from pg_class where relforcerowsecurity and relnamespace = 'public'::regnamespace`;
      const [a] = await tx`select count(*)::int as n from users where role = 'super_admin' and status = 'active'`;
      const [c] = await tx`select status from ai_credentials where revoked_at is null limit 1`;
      const [p] = await tx`select count(*)::int as n from projects where visibility = 'public' and deleted_at is null`;
      return { tables: t!.n as number, forced: f!.n as number, admins: a!.n as number, cred: c?.status as string | undefined, demos: p!.n as number };
    });
    checks.push({ id: "database", label: "Banco de dados", ok: true, detail: "Conectado." });
    checks.push({ id: "schema", label: "Esquema e RLS", ok: r.tables >= 20 && r.forced >= 10,
      detail: `${r.tables} tabelas, ${r.forced} com RLS forçada; ${r.demos} demos públicas.` });
    checks.push({ id: "admin", label: "Administrador inicial", ok: r.admins > 0,
      detail: r.admins > 0 ? `${r.admins} super administrador(es).` : "Nenhum: rode npm run admin:create." });
    checks.push({ id: "ai_key", label: "Chave da Anthropic", ok: r.cred === "valid",
      detail: r.cred ? `Cadastrada, status: ${r.cred}.` : "Não cadastrada (cadastre em /admin)." });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    checks.push({ id: "database", label: "Banco de dados", ok: false, detail: `Falha ao conectar: ${msg.replace(/postgres(ql)?:\/\/\S+/g, "[url]").slice(0, 160)}` });
  }
  return checks;
}
