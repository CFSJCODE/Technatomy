import { apiRoute } from "@/server/http";
import { NewPassword, setUserPassword } from "@/server/auth/users";

/**
 * Redefinir a senha de outra conta. Exige a permissão admin.users e a senha de quem pede confirmada há pouco;
 * o alcance de cada papel e o que a troca encerra estão em setUserPassword.
 */
export const POST = apiRoute({ permission: "admin.users", sensitive: true, body: NewPassword }, ({ user, params, body, ip }) =>
  setUserPassword({ id: user!.id, role: user!.role }, params.id!, body.password, ip));
