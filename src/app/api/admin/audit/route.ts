import { apiRoute } from "@/server/http";
import { withContext } from "@/server/db";

export const GET = apiRoute({ permission: "admin.access" }, async ({ user, req }) => {
  const action = req.nextUrl.searchParams.get("action")?.slice(0, 60) ?? null;
  return withContext({ userId: user!.id, role: user!.role }, async (tx) => ({
    entries: await tx`select a.id, a.action, a.target_type, a.target_id, host(a.ip) as ip, a.details, a.created_at, u.email as actor
      from audit_logs a left join users u on u.id = a.actor_id
      where (${action}::text is null or a.action like ${action ? action + "%" : "%"}) order by a.id desc limit 200`,
  }));
});
