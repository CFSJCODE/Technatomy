import { asSystem } from "./db";

/**
 * Janela fixa no Postgres (funciona com várias instâncias sem Redis).
 * Retorna se a requisição cabe no limite; o incremento é atômico (upsert).
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean; remaining: number }> {
  const windowStart = new Date(Math.floor(Date.now() / (windowSeconds * 1000)) * windowSeconds * 1000);
  const [row] = await asSystem((tx) => tx<{ count: number }[]>`
    insert into rate_limit_buckets (key, window_start, count) values (${key}, ${windowStart}, 1)
    on conflict (key, window_start) do update set count = rate_limit_buckets.count + 1
    returning count`);
  const count = row?.count ?? limit + 1;
  return { allowed: count <= limit, remaining: Math.max(0, limit - count) };
}
