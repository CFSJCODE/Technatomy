import { hash, verify } from "@node-rs/argon2";

// Argon2id com os parâmetros mínimos recomendados pela OWASP (m=19 MiB, t=2, p=1).
// O enum Algorithm é `const enum` (incompatível com isolatedModules): 2 = Argon2id.
const OPTIONS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const MIN_PASSWORD_LENGTH = 12;

export function passwordProblem(pw: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) return `A senha precisa de pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  if (pw.length > 256) return "A senha é longa demais.";
  return null;
}

export const hashPassword = (pw: string) => hash(pw, OPTIONS);
export async function verifyPassword(stored: string, pw: string) {
  try { return await verify(stored, pw); } catch { return false; }
}

/** Hash fixo para gastar o mesmo tempo quando o e-mail não existe (evita enumeração por tempo). */
let dummy: Promise<string> | null = null;
export async function burnPasswordTime(pw: string) {
  dummy ??= hashPassword("technatomy-dummy-password");
  await verifyPassword(await dummy, pw);
}
