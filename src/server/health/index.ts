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
    checks.push({ id: "migrations", label: "Migrações do banco", ok: false, detail: "Depende do banco." });
    checks.push({ id: "admin", label: "Administrador inicial", ok: false, detail: "Depende do banco." });
    checks.push({ id: "ai_key", label: "Chave da Anthropic", ok: false, detail: "Depende do banco." });
    checks.push({ id: "job_runner", label: "Executor de gerações", ok: false, detail: "Depende do banco." });
    return checks;
  }

  try {
    const { asSystem } = await import("../db");
    const { pendingMigrations } = await import("../schema-level");
    const r = await asSystem(async (tx) => {
      const [t] = await tx`select count(*)::int as n from pg_tables where schemaname = 'public'`;
      const [f] = await tx`select count(*)::int as n from pg_class where relforcerowsecurity and relnamespace = 'public'::regnamespace`;
      const [a] = await tx`select count(*)::int as n from users where role = 'super_admin' and status = 'active'`;
      const [c] = await tx`select status from ai_credentials where revoked_at is null limit 1`;
      const [p] = await tx`select count(*)::int as n from projects where visibility = 'public' and deleted_at is null`;
      const [q] = await tx`select count(*)::int as n from generation_jobs where status = 'queued' and created_at < now() - interval '3 minutes'`;
      const pending = await pendingMigrations(tx);
      return { tables: t!.n as number, forced: f!.n as number, admins: a!.n as number, cred: c?.status as string | undefined, demos: p!.n as number, stuck: q!.n as number, pending };
    });
    checks.push({ id: "database", label: "Banco de dados", ok: true, detail: "Conectado." });
    checks.push({ id: "schema", label: "Esquema e RLS", ok: r.tables >= 20 && r.forced >= 10,
      detail: `${r.tables} tabelas, ${r.forced} com RLS forçada; ${r.demos} demos públicas.` });
    // Código e banco sobem em momentos diferentes: aqui aparece quando o banco ficou para trás e o que isso desliga.
    checks.push({ id: "migrations", label: "Migrações do banco", ok: r.pending.length === 0,
      detail: r.pending.length === 0 ? "Em dia com o código."
        : `Pendente: ${r.pending.map((m) => `${m.name} (sem ela: ${m.unlocks} indisponível)`).join("; ")}. O arquivo está em db/migrations.` });
    checks.push({ id: "admin", label: "Administrador inicial", ok: r.admins > 0,
      detail: r.admins > 0 ? `${r.admins} super administrador(es).` : "Nenhum: abra /setup para criar." });
    checks.push({ id: "ai_key", label: "Chave da Anthropic", ok: r.cred === "valid",
      detail: r.cred ? `Cadastrada, status: ${r.cred}.` : "Não cadastrada (cadastre em /admin)." });
    // Verificação real do executor: gerações esquecidas na fila são o sintoma de que nada as está processando.
    const { runnerMode } = await import("../ai/runner");
    const where = runnerMode() === "inline" ? "na própria função, após a resposta (até 300 s por geração)" : "em processo dedicado (npm run worker)";
    checks.push({ id: "job_runner", label: "Executor de gerações", ok: r.stuck === 0,
      detail: r.stuck === 0 ? `Roda ${where}. Fila sem pendências antigas.` : `${r.stuck} geração(ões) na fila há mais de 3 minutos; o executor (${where}) parece parado.` });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    checks.push({ id: "database", label: "Banco de dados", ok: false, detail: `Falha ao conectar: ${msg.replace(/postgres(ql)?:\/\/\S+/g, "[url]").slice(0, 160)}` });
  }
  return checks;
}
