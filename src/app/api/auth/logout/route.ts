import { NextResponse } from "next/server";
import { apiRoute } from "@/server/http";
import { revokeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookies";

export const POST = apiRoute({ permission: "public" }, async ({ user }) => {
  if (user) await revokeSession(user.sessionId);
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
