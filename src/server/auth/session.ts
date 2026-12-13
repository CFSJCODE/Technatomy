import { createHash, randomBytes } from "node:crypto";
import { asSystem, type Role } from "../db";
import { burnPasswordTime, verifyPassword } from "./password";
import { audit } from "../audit";

export const SESSION_TTL_MS = 7 * 24 * 3600_000;
/** Janela após login/reautenticação em que operações sensíveis (chave da API, papéis) são aceitas. */
export const REAUTH_WINDOW_MS = 10 * 60_000;
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;

export interface SessionUser {
  id: string; email: string; displayName: string; role: Role;
  sessionId: string; reauthAt: Date | null;
}

const tokenId = (token: string) => createHash("sha256").update(token).digest("hex");

export type LoginResult =
  | { ok: true; token: string; expiresAt: Date; user: SessionUser }
  | { ok: false; reason: "invalid" | "locked" | "blocked" };

/** Resposta idêntica para e-mail inexistente e senha errada (sem enumeração de contas). */
export async function login(email: string, password: string, meta: { ip?: string; userAgent?: string }): Promise<LoginResult> {
  const normalized = email.trim().toLowerCase();
  const [user] = await asSystem((tx) => tx<{
    id: string; email: string; display_name: string; role: Role; status: string;
    password_hash: string; locked_until: Date | null;
  }[]>`select id, email, display_name, role, status, password_hash, locked_until from users where email = ${normalized}`);

  if (!user) {
    await burnPasswordTime(password);
    return { ok: false, reason: "invalid" };
  }
  if (user.locked_until && user.locked_until > new Date()) return { ok: false, reason: "locked" };
  const valid = await verifyPassword(user.password_hash, password);
  if (!valid) {
    await asSystem(async (tx) => {
      await tx`update users set failed_logins = failed_logins + 1,
        locked_until = case when failed_logins + 1 >= ${MAX_FAILED} then now() + ${LOCK_MS / 1000} * interval '1 second' else locked_until end
        where id = ${user.id}`;
      await audit(tx, { actorId: user.id, action: "auth.login_failed", ip: meta.ip });
    });
    return { ok: false, reason: "invalid" };
  }
  if (user.status !== "active") return { ok: false, reason: "blocked" };

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const id = tokenId(token);
  await asSystem(async (tx) => {
    await tx`insert into sessions (id, user_id, expires_at, reauth_at, ip, user_agent)
      values (${id}, ${user.id}, ${expiresAt}, now(), ${meta.ip ?? null}, ${meta.userAgent?.slice(0, 300) ?? null})`;
    await tx`update users set failed_logins = 0, locked_until = null, last_login_at = now() where id = ${user.id}`;
    await audit(tx, { actorId: user.id, action: "auth.login", ip: meta.ip });
  });
  return {
    ok: true, token, expiresAt,
    user: { id: user.id, email: user.email, displayName: user.display_name, role: user.role, sessionId: id, reauthAt: new Date() },
  };
}

/** Valida o token do cookie. O papel vem sempre do banco (mudança de papel/bloqueio vale na hora). */
export async function resolveSession(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token || token.length > 200) return null;
  const id = tokenId(token);
  const [row] = await asSystem((tx) => tx<{
    id: string; email: string; display_name: string; role: Role; reauth_at: Date | null;
  }[]>`update sessions s set last_seen_at = now()
      from users u
      where s.id = ${id} and u.id = s.user_id and s.revoked_at is null and s.expires_at > now() and u.status = 'active'
      returning u.id, u.email, u.display_name, u.role, s.reauth_at`);
  if (!row) return null;
  return { id: row.id, email: row.email, displayName: row.display_name, role: row.role, sessionId: id, reauthAt: row.reauth_at };
}

export function hasRecentReauth(user: SessionUser, now = Date.now()): boolean {
  return !!user.reauthAt && now - user.reauthAt.getTime() < REAUTH_WINDOW_MS;
}

/** Reautenticação para operações sensíveis: confirma a senha e renova reauth_at da sessão atual. */
export async function reauthenticate(user: SessionUser, password: string, ip?: string): Promise<boolean> {
  const [row] = await asSystem((tx) => tx<{ password_hash: string }[]>`select password_hash from users where id = ${user.id}`);
  const ok = !!row && (await verifyPassword(row.password_hash, password));
  await asSystem(async (tx) => {
    if (ok) await tx`update sessions set reauth_at = now() where id = ${user.sessionId}`;
    await audit(tx, { actorId: user.id, action: ok ? "auth.reauth" : "auth.reauth_failed", ip });
  });
  return ok;
}

export async function revokeSession(sessionId: string) {
  await asSystem((tx) => tx`update sessions set revoked_at = now() where id = ${sessionId} and revoked_at is null`);
}

export async function revokeAllSessions(userId: string, actorId: string) {
  await asSystem(async (tx) => {
    await tx`update sessions set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
    await audit(tx, { actorId, action: "auth.sessions_revoked", targetType: "user", targetId: userId });
  });
}
