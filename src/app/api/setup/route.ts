import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRoute, HttpError } from "@/server/http";
import { asSystem, withContext } from "@/server/db";
import { hashPassword, passwordProblem } from "@/server/auth/password";
import { audit } from "@/server/audit";
import { seedReferenceData, seedDemoProjects } from "@/server/seed";
import { login } from "@/server/auth/session";
import { SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/cookies";

/**
 * Configuração inicial (primeira execução): cria o Super Administrador e os dados de referência.
 * Só funciona enquanto o banco não tem NENHUM usuário — depois disso responde 409 para sempre.
 * A senha é digitada pelo proprietário no navegador; nunca passa por terminal, log ou chat.
 */
const Body = z.object({
  email: z.string().email().max(254),
  displayName: z.string().trim().min(1).max(80),
  password: z.string().min(1).max(256),
});

export const POST = apiRoute({ permission: "public", body: Body, rate: { scope: "setup", limit: 5, windowSeconds: 900 } }, async ({ req, body, ip }) => {
  const problem = passwordProblem(body.password);
  if (problem) throw new HttpError(400, "weak_password", problem);
  const email = body.email.trim().toLowerCase();
  const hash = await hashPassword(body.password);

  const adminId = await asSystem(async (tx) => {
    // trava de transação: duas requisições simultâneas não criam dois administradores
    await tx`select pg_advisory_xact_lock(hashtext('technatomy:setup'))`;
    const [c] = await tx<{ n: number }[]>`select count(*)::int as n from users`;
    if (c!.n > 0) throw new HttpError(409, "already_configured", "O Technatomy já foi configurado.");
    const [u] = await tx<{ id: string }[]>`
      insert into users (email, password_hash, display_name, role) values (${email}, ${hash}, ${body.displayName}, 'super_admin') returning id`;
    await audit(tx, { actorId: u!.id, action: "setup.super_admin_created", targetType: "user", targetId: u!.id, ip });
    await seedReferenceData(tx, u!.id);
    return u!.id;
  });
  await withContext({ userId: adminId, role: "super_admin" }, (tx) => seedDemoProjects(tx, adminId));

  const r = await login(email, body.password, { ip, userAgent: req.headers.get("user-agent") ?? undefined });
  const res = NextResponse.json({ ok: true });
  if (r.ok) res.cookies.set(SESSION_COOKIE, r.token, sessionCookieOptions(r.expiresAt));
  return res;
});
