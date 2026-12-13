import postgres from "postgres";
import { serverEnv } from "./env";

export type Role = "super_admin" | "admin" | "editor" | "viewer";
/** Contexto de segurança de uma transação. "system" = worker/scripts; "anonymous" = visitante. */
export interface DbContext {
  userId: string | null; role: Role | "system" | "anonymous";
  /** Lixeira: a transação também enxerga os projetos excluídos do próprio usuário. Só para excluir, restaurar ou listar a lixeira. */
  trash?: boolean;
}
export type Tx = postgres.TransactionSql;

const g = globalThis as unknown as { __technatomySql?: postgres.Sql };

/** Pool único por processo (o HMR do Next reavalia módulos; o globalThis evita vazar conexões). */
export function db(): postgres.Sql {
  const url = serverEnv.databaseUrl;
  // Pooler em modo transação (Supavisor :6543) não suporta prepared statements nomeados.
  const transactionPooler = /:6543\//.test(url);
  g.__technatomySql ??= postgres(url, { max: 10, idle_timeout: 30, prepare: !transactionPooler, onnotice: () => {} });
  return g.__technatomySql;
}

/**
 * Executa fn numa transação com app.user_id/app.role/app.trash definidos via set_config(..., true),
 * ou seja, válidos SÓ nesta transação. As políticas RLS (FORCE) leem esses valores,
 * então um bug de autorização na aplicação ainda esbarra no banco.
 */
export async function withContext<T>(ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().begin(async (tx) => {
    await tx`select set_config('app.user_id', ${ctx.userId ?? ""}, true), set_config('app.role', ${ctx.role}, true),
      set_config('app.trash', ${ctx.trash ? "on" : "off"}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

export const asSystem = <T>(fn: (tx: Tx) => Promise<T>) => withContext({ userId: null, role: "system" }, fn);

export async function closeDb() {
  await g.__technatomySql?.end({ timeout: 5 });
  g.__technatomySql = undefined;
}
