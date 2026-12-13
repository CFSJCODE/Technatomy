import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRoute, HttpError } from "@/server/http";
import { login } from "@/server/auth/session";
import { SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/cookies";
import { rateLimit } from "@/server/rate-limit";

const Body = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) });

export const POST = apiRoute({ permission: "public", body: Body, rate: { scope: "login-ip", limit: 20, windowSeconds: 300 } }, async ({ req, body, ip }) => {
  // limite adicional por conta, contra força bruta distribuída em vários IPs
  if (!(await rateLimit(`login-email:${body.email.toLowerCase()}`, 10, 900)).allowed) {
    throw new HttpError(429, "rate_limited", "Muitas tentativas para esta conta. Aguarde alguns minutos.");
  }
  const r = await login(body.email, body.password, { ip, userAgent: req.headers.get("user-agent") ?? undefined });
  if (!r.ok) {
    const message = r.reason === "locked" ? "Conta temporariamente bloqueada por tentativas falhas. Tente em 15 minutos."
      : r.reason === "blocked" ? "Conta desativada. Fale com um administrador."
      : "E-mail ou senha incorretos.";
    return NextResponse.json({ error: r.reason, message }, { status: r.reason === "invalid" ? 401 : 403 });
  }
  const res = NextResponse.json({ ok: true, user: { displayName: r.user.displayName, role: r.user.role } });
  res.cookies.set(SESSION_COOKIE, r.token, sessionCookieOptions(r.expiresAt));
  return res;
});
