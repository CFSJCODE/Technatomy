import { serverEnv } from "../env";

/** Em produção o prefixo __Host- obriga Secure + Path=/ + sem Domain (cookie não vaza para subdomínios). */
export const SESSION_COOKIE = serverEnv.isProduction ? "__Host-tn_session" : "tn_session";

export function sessionCookieOptions(expires: Date) {
  return { httpOnly: true, secure: serverEnv.isProduction, sameSite: "lax" as const, path: "/", expires };
}
