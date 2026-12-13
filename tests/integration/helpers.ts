import { asSystem, closeDb, type Role } from "@/server/db";
import { hashPassword } from "@/server/auth/password";

export async function resetDb() {
  await asSystem((tx) => tx`truncate users, sessions, workspaces, projects, scene_versions, generation_jobs,
    usage_events, ai_credentials, audit_logs, rate_limit_buckets, favorites restart identity cascade`);
}

export async function createUser(email: string, role: Role, password = "senha-de-teste-123") {
  const hash = await hashPassword(password);
  const [u] = await asSystem((tx) => tx<{ id: string }[]>`
    insert into users (email, password_hash, display_name, role) values (${email}, ${hash}, ${email.split("@")[0]!}, ${role}) returning id`);
  return u!.id;
}

export { closeDb };
