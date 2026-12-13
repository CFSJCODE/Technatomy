import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** Carrega .env.local / .env sem sobrescrever variáveis já definidas (scripts fora do Next). */
export function loadEnv() {
  for (const name of [".env.local", ".env"]) {
    const p = path.join(import.meta.dirname, "..", name);
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && m[1] && process.env[m[1]] === undefined) process.env[m[1]] = m[2]?.replace(/^"(.*)"$/, "$1");
    }
  }
}
