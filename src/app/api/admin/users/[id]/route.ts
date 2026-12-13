import { z } from "zod";
import { apiRoute, HttpError } from "@/server/http";
import { asSystem, type Role } from "@/server/db";
import { canAssignRole } from "@/server/auth/rbac";
import { revokeAllSessions } from "@/server/auth/session";
import { audit } from "@/server/audit";

const Body = z.object({
  role: z.enum(["super_admin", "admin", "editor", "viewer"]).optional(),
  status: z.enum(["active", "blocked"]).optional(),
  revokeSessions: z.boolean().optional(),
});

export const PATCH = apiRoute({ permission: "admin.users", sensitive: true, body: Body }, async ({ user, params, body, ip }) => {
  if (params.id === user!.id && (body.role || body.status === "blocked")) throw new HttpError(400, "self", "Você não pode alterar o próprio papel nem se bloquear.");
  return asSystem(async (tx) => {
    const [target] = await tx<{ role: Role }[]>`select role from users where id = ${params.id!} for update`;
    if (!target) throw new HttpError(404, "not_found", "Usuário não encontrado.");
    // admin não mexe em admins/super_admins; ninguém atribui papel acima do que pode atribuir
    if (!canAssignRole(user!.role, target.role) || (body.role && !canAssignRole(user!.role, body.role))) {
      throw new HttpError(403, "forbidden", "Seu papel não permite esta alteração.");
    }
    if (target.role === "super_admin" && body.role && body.role !== "super_admin") {
      const [{ n }] = (await tx<{ n: number }[]>`select count(*)::int as n from users where role = 'super_admin' and status = 'active'`) as unknown as [{ n: number }];
      if (n <= 1) throw new HttpError(400, "last_super_admin", "Não é possível rebaixar o último Super Administrador.");
    }
    await tx`update users set role = coalesce(${body.role ?? null}, role), status = coalesce(${body.status ?? null}, status) where id = ${params.id!}`;
    await audit(tx, { actorId: user!.id, action: "user.updated", targetType: "user", targetId: params.id!, ip, details: body });
    if (body.revokeSessions || body.status === "blocked" || body.role) await revokeAllSessions(params.id!, user!.id);
    return { ok: true };
  });
});
