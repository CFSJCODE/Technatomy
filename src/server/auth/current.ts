import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { resolveSession, type SessionUser } from "./session";
import { SESSION_COOKIE } from "./cookies";
import { can, type Permission } from "./rbac";

/** Camada de acesso a dados: um único ponto que lê o cookie e valida a sessão (memoizado por requisição). */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return resolveSession(token);
});

/** Para páginas: sem sessão → /login; sem permissão → 404 (não revela que a rota existe). */
export async function requirePageUser(permission?: Permission, from?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login${from ? `?next=${encodeURIComponent(from)}` : ""}`);
  if (permission && !can(user.role, permission)) {
    const { notFound } = await import("next/navigation");
    notFound();
  }
  return user;
}
