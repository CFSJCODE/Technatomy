import { apiRoute, HttpError } from "@/server/http";
import { withContext } from "@/server/db";
import { revokeCredential } from "@/server/ai/credentials";

export const DELETE = apiRoute({ permission: "admin.credentials", sensitive: true }, async ({ user, params, ip }) => {
  const ok = await withContext({ userId: user!.id, role: user!.role }, (tx) => revokeCredential(tx, params.id!, user!.id, ip));
  if (!ok) throw new HttpError(404, "not_found", "Credencial não encontrada ou já revogada.");
  return { ok: true };
});
