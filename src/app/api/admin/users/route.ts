import { apiRoute } from "@/server/http";
import { asSystem } from "@/server/db";
import { NewUser, createUser } from "@/server/auth/users";

export const GET = apiRoute({ permission: "admin.users" }, async () => ({
  // users/sessions não têm RLS (acesso só via servidor); a permissão admin.users já foi verificada pelo apiRoute
  users: await asSystem((tx) => tx`select u.id, u.email, u.display_name, u.role, u.status, u.created_at, u.last_login_at, u.locked_until,
      (select count(*)::int from sessions s where s.user_id = u.id and s.revoked_at is null and s.expires_at > now()) as active_sessions,
      (select coalesce(sum(cost_usd), 0)::float from usage_events e where e.user_id = u.id and e.created_at >= date_trunc('month', now())) as month_cost
    from users u order by u.created_at limit 500`),
}));

/**
 * Criar uma conta: permissão admin.users e a senha de quem cria confirmada há pouco. A senha inicial é digitada
 * por quem cria e nunca volta na resposta; o papel que cada um pode dar está em createUser.
 */
export const POST = apiRoute({ permission: "admin.users", sensitive: true, body: NewUser }, ({ user, body, ip }) =>
  createUser({ id: user!.id, role: user!.role }, body, ip));
