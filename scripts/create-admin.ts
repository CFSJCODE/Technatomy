/**
 * Cria (ou promove) o Super Administrador inicial.
 *   npm run admin:create -- --email voce@exemplo.com --name "Seu Nome"
 * A senha é lida de TECHNATOMY_ADMIN_PASSWORD; se ausente, é gerada e exibida UMA vez no terminal.
 * (Nunca passe senha por argumento de linha de comando: ela fica no histórico do shell.)
 */
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { loadEnv } from "./env";
loadEnv();
const { asSystem, closeDb } = await import("../src/server/db");
const { hashPassword, passwordProblem } = await import("../src/server/auth/password");
const { audit } = await import("../src/server/audit");

const { values } = parseArgs({ options: { email: { type: "string" }, name: { type: "string", default: "Administrador" } } });
if (!values.email) throw new Error("Informe --email");
const email = values.email.trim().toLowerCase();
const generated = !process.env.TECHNATOMY_ADMIN_PASSWORD;
const password = process.env.TECHNATOMY_ADMIN_PASSWORD ?? randomBytes(18).toString("base64url");
const problem = passwordProblem(password);
if (problem) throw new Error(problem);

const hash = await hashPassword(password);
await asSystem(async (tx) => {
  const [u] = await tx<{ id: string }[]>`
    insert into users (email, password_hash, display_name, role) values (${email}, ${hash}, ${values.name!}, 'super_admin')
    on conflict (email) do update set role = 'super_admin', password_hash = excluded.password_hash, status = 'active', failed_logins = 0, locked_until = null
    returning id`;
  await audit(tx, { actorId: null, action: "admin.bootstrap_super_admin", targetType: "user", targetId: u!.id });
});
console.log(`Super Administrador pronto: ${email}`);
if (generated) console.log(`Senha gerada (anote agora, ela não será exibida de novo): ${password}`);
await closeDb();
