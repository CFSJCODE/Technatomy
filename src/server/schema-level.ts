import type { Tx } from "./db";

/**
 * Migrações de db/migrations que este código pressupõe. Cada uma é reconhecida por um objeto que só existe
 * depois dela, e não por uma tabela de controle: assim a verificação vale igual no Postgres local
 * (scripts/migrate.ts) e no Supabase, que guarda o histórico de migrações do jeito dele.
 *
 * Código e banco são implantados em momentos diferentes. Quando o banco fica para trás, o ambiente precisa
 * dizer o que falta em vez de responder "erro interno".
 */
const REQUIRED: readonly { name: string; unlocks: string; table: string; policy: string }[] = [
  { name: "0003_user_flows_rls", unlocks: "exclusão de projetos", table: "projects", policy: "projects_read_trash" },
];

export interface PendingMigration { name: string; unlocks: string }

export async function pendingMigrations(tx: Tx): Promise<PendingMigration[]> {
  const pending: PendingMigration[] = [];
  for (const m of REQUIRED) {
    const found = await tx`select 1 from pg_policies where schemaname = 'public' and tablename = ${m.table} and policyname = ${m.policy}`;
    if (!found.length) pending.push({ name: m.name, unlocks: m.unlocks });
  }
  return pending;
}
