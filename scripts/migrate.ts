/**
 * Aplica migrações SQL de db/migrations em ordem lexicográfica, uma transação por arquivo.
 * Registra cada arquivo (nome + SHA-256) em schema_migrations; um arquivo já aplicado
 * cujo conteúdo mudou interrompe o processo (migração aplicada é imutável).
 */
import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import postgres from "postgres";
import { loadEnv } from "./env";

loadEnv();
const url = process.argv[2] ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL ausente");

const sql = postgres(url, { max: 1, onnotice: () => {} });
const dir = path.join(import.meta.dirname, "..", "db", "migrations");

async function main() {
  await sql`create table if not exists schema_migrations (
    name text primary key, sha256 text not null, applied_at timestamptz not null default now())`;
  const applied = new Map(
    (await sql<{ name: string; sha256: string }[]>`select name, sha256 from schema_migrations`).map((r) => [r.name, r.sha256]),
  );
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const text = readFileSync(path.join(dir, file), "utf8");
    const hash = createHash("sha256").update(text).digest("hex");
    const prev = applied.get(file);
    if (prev) {
      if (prev !== hash) throw new Error(`Migração ${file} foi alterada após aplicada. Crie uma nova migração.`);
      continue;
    }
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into schema_migrations (name, sha256) values (${file}, ${hash})`;
    });
    console.log(`aplicada: ${file}`);
  }
  console.log("migrações em dia");
}

main().then(() => sql.end()).catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
