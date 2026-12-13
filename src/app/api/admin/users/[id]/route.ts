import { apiRoute } from "@/server/http";
import { UserPatch, updateUser } from "@/server/auth/users";

/**
 * Trocar o papel, bloquear, reativar ou encerrar as sessões de outra conta. Exige a permissão admin.users e a
 * senha confirmada há pouco; o que cada papel pode alterar está em updateUser.
 */
export const PATCH = apiRoute({ permission: "admin.users", sensitive: true, body: UserPatch }, ({ user, params, body, ip }) =>
  updateUser({ id: user!.id, role: user!.role }, params.id!, body, ip));
