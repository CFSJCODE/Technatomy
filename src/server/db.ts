import postgres from "postgres";
import { serverEnv } from "./env";

export type Role = "super_admin" | "admin" | "editor" | "viewer";
/** Contexto de segurança de uma transação. "system" = worker/scripts; "anonymous" = visitante. */
export interface DbContext { userId: string | null; role: Role | "system" | "anonymous" }
export type Tx = postgres.TransactionSql;

const g = globalThis as unknown as { __technatomySql?: postgres.Sql };

/** Pool único por processo (o HMR do Next reavalia módulos; o globalThis evita vazar conexões). */
export function db(): postgres.Sql {
  g.__technatomySql ??= postgres(serverEnv.databaseUrl, { max: 10, idle_timeout: 30, onnotice: () => {} });
  return g.__technatomySql;
}

/**
 * Executa fn numa transação com app.user_id/app.role definidos via set_config(..., true),
 * ou seja, válidos SÓ nesta transação. As políticas RLS (FORCE) leem esses valores,
 * então um bug de autorização na aplicação ainda esbarra no banco.
 */
export async function withContext<T>(ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().begin(async (tx) => {
    await tx`select set_config('app.user_id', ${ctx.userId ?? ""}, true), set_config('app.role', ${ctx.role}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

export const asSystem = <T>(fn: (tx: Tx) => Promise<T>) => withContext({ userId: null, role: "system" }, fn);

export async function closeDb() {
  await g.__technatomySql?.end({ timeout: 5 });
  g.__technatomySql = undefined;
}
