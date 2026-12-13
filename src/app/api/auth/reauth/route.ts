import { z } from "zod";
import { apiRoute, HttpError } from "@/server/http";
import { reauthenticate } from "@/server/auth/session";

export const POST = apiRoute({ body: z.object({ password: z.string().min(1).max(256) }), rate: { scope: "reauth", limit: 5, windowSeconds: 300 } },
  async ({ user, body, ip }) => {
    if (!(await reauthenticate(user!, body.password, ip))) throw new HttpError(401, "invalid", "Senha incorreta.");
    return { ok: true };
  });
