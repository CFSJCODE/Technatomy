import { z } from "zod";
import { withContext, type Role, type Tx } from "../db";
import { audit } from "../audit";
import { HttpError } from "../http-error";
import type { Actor } from "../projects";
import { hashPassword, passwordProblem } from "./password";
import { can, canAssignRole } from "./rbac";

const ROLES = ["super_admin", "admin", "editor", "viewer"] as const;
const STATUSES = ["active", "blocked"] as const;
export type UserStatus = (typeof STATUSES)[number];

/** O corpo de um pedido de alteração de conta: só o que vier muda. */
export const UserPatch = z.object({
  role: z.enum(ROLES).optional(),
  status: z.enum(STATUSES).optional(),
  revokeSessions: z.boolean().optional(),
});
export type UserPatch = z.infer<typeof UserPatch>;

/**
 * O corpo de um pedido de criação de conta. O tamanho mínimo da senha não está aqui: é a regra de
 * passwordProblem, a mesma do primeiro acesso, com a mensagem dela.
 */
export const NewUser = z.object({
  email: z.string().trim().toLowerCase().max(254).email(),
  displayName: z.string().trim().min(1).max(80),
  role: z.enum(ROLES),
  password: z.string().min(1).max(256),
});
export type NewUser = z.infer<typeof NewUser>;

/** Uma conta como as telas de administração a recebem: nunca o hash da senha. */
export interface ManagedUser { id: string; email: string; displayName: string; role: Role; status: UserStatus }
export type UserChange = "role" | "status";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new HttpError(404, "not_found", "Usuário não encontrado.");

/**
 * Onde toda alteração de contas roda: uma transação, uma de cada vez, com o papel de quem pede lido do banco
 * depois de a vez dele chegar.
 *
 * O papel que vem na sessão foi lido antes, no começo do pedido. Entre aquela leitura e a alteração, outro
 * administrador pode ter rebaixado ou bloqueado quem pede: dois super admins que se rebaixam ao mesmo tempo
 * passariam os dois, cada um com o papel antigo, e o sistema ficaria sem nenhum. Com a fila e a leitura na vez,
 * o segundo já é admin quando a vez dele começa e é recusado pela regra. Como ninguém altera a própria conta
 * por aqui, quem pede continua super admin ativo depois de qualquer alteração: sempre sobra um.
 */
function manage<T>(actor: Actor, work: (tx: Tx, actorRole: Role) => Promise<T>): Promise<T> {
  return withContext({ userId: actor.id, role: actor.role }, async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('technatomy:users'))`;
    const [me] = await tx<{ role: Role; status: UserStatus }[]>`select role, status from users where id = ${actor.id}`;
    if (!me || me.status !== "active") throw new HttpError(401, "unauthenticated", "Faça login para continuar.");
    if (!can(me.role, "admin.users")) throw new HttpError(403, "forbidden", "Você não tem permissão para isso.");
    return work(tx, me.role);
  });
}

/**
 * Troca o papel, bloqueia, reativa ou encerra as sessões de OUTRA conta. Tudo numa transação só: a alteração,
 * as sessões encerradas e os registros de auditoria valem juntos ou não valem.
 *
 * Trocar o papel e bloquear encerram as sessões ativas da pessoa; reativar limpa também as tentativas erradas
 * e o bloqueio temporário, senão a conta reativada continuaria sem conseguir entrar.
 */
export async function updateUser(actor: Actor, targetId: string, patch: UserPatch, ip?: string): Promise<{ user: ManagedUser; changed: UserChange[]; sessionsRevoked: number }> {
  // O banco devolve o id em minúsculas e aceita maiúsculas: a comparação com o id de quem pede é pela forma do banco.
  if (!UUID.test(targetId)) throw notFound();
  const id = targetId.toLowerCase();
  if (id === actor.id) throw new HttpError(400, "self", "Você não pode alterar a própria conta por aqui.");
  if (patch.role === undefined && patch.status === undefined && patch.revokeSessions !== true) {
    throw new HttpError(400, "empty_patch", "Nada para alterar.");
  }

  return manage(actor, async (tx, actorRole) => {
    const [target] = await tx<{ id: string; email: string; display_name: string; role: Role; status: UserStatus }[]>`
      select id, email, display_name, role, status from users where id = ${id} for update`;
    if (!target) throw notFound();
    // Dois limites: em quem o papel de quem pede pode mexer, e que papel ele pode atribuir.
    if (!canAssignRole(actorRole, target.role) || (patch.role !== undefined && !canAssignRole(actorRole, patch.role))) {
      throw new HttpError(403, "forbidden", "Seu papel não permite esta alteração.");
    }

    const role = patch.role ?? target.role;
    const status = patch.status ?? target.status;
    const changes: Partial<Record<UserChange, { from: string; to: string }>> = {};
    if (role !== target.role) changes.role = { from: target.role, to: role };
    if (status !== target.status) changes.status = { from: target.status, to: status };
    const changed = Object.keys(changes) as UserChange[];

    if (changed.length > 0) {
      const reactivated = changes.status?.to === "active";
      await tx`update users set role = ${role}, status = ${status}${reactivated ? tx`, failed_logins = 0, locked_until = null` : tx``} where id = ${id}`;
      await audit(tx, { actorId: actor.id, action: "user.updated", targetType: "user", targetId: id, ip, details: { changes } });
    }
    const revoke = patch.revokeSessions === true || changes.role !== undefined || changes.status?.to === "blocked";
    const sessionsRevoked = revoke ? await endSessions(tx, id, actor.id, ip) : 0;
    return { user: { id, email: target.email, displayName: target.display_name, role, status }, changed, sessionsRevoked };
  });
}

/**
 * Cria uma conta com a senha inicial que quem cria digitou. O sistema não manda e-mail: a senha é combinada com a
 * pessoa por fora. Ela não volta na resposta nem entra na auditoria; no banco fica só o hash.
 */
export async function createUser(actor: Actor, input: NewUser, ip?: string): Promise<{ user: ManagedUser }> {
  const problem = passwordProblem(input.password);
  if (problem) throw new HttpError(400, "weak_password", problem);
  // O hash custa dezenas de milissegundos e 19 MiB de memória: é feito antes da transação, para não segurar a fila.
  const hash = await hashPassword(input.password);

  return manage(actor, async (tx, actorRole) => {
    if (!canAssignRole(actorRole, input.role)) throw new HttpError(403, "forbidden", "Seu papel não permite criar uma conta com este papel.");
    // A coluna do e-mail não distingue maiúsculas: "do nothing" deixa o próprio banco dizer que o endereço já tem conta.
    const [created] = await tx<{ id: string }[]>`
      insert into users (email, password_hash, display_name, role) values (${input.email}, ${hash}, ${input.displayName}, ${input.role})
      on conflict (email) do nothing returning id`;
    if (!created) throw new HttpError(409, "email_taken", "Já existe um usuário com este e-mail.");
    await audit(tx, { actorId: actor.id, action: "user.created", targetType: "user", targetId: created.id, ip, details: { role: input.role } });
    return { user: { id: created.id, email: input.email, displayName: input.displayName, role: input.role, status: "active" } };
  });
}

export const NewPassword = z.object({ password: z.string().min(1).max(256) });
export type NewPassword = z.infer<typeof NewPassword>;

/**
 * Redefinir a senha de outra conta: quem administra define uma senha nova e combina com a pessoa por fora (o sistema
 * não envia e-mail). Vale a mesma regra de alcance de updateUser: ninguém mexe na própria conta por aqui, e um admin
 * só alcança quem está abaixo de admin. A senha nova substitui a antiga, limpa as tentativas erradas e o bloqueio
 * temporário (não reativa uma conta bloqueada) e encerra as sessões ativas da pessoa. A senha nunca vai para a
 * auditoria nem para a resposta.
 */
export async function setUserPassword(actor: Actor, targetId: string, password: string, ip?: string): Promise<{ sessionsRevoked: number }> {
  if (!UUID.test(targetId)) throw notFound();
  const id = targetId.toLowerCase();
  if (id === actor.id) throw new HttpError(400, "self", "Você não pode alterar a própria conta por aqui.");
  const problem = passwordProblem(password);
  if (problem) throw new HttpError(400, "weak_password", problem);
  // O hash custa dezenas de milissegundos e 19 MiB de memória: é feito antes da transação, para não segurar a fila.
  const hash = await hashPassword(password);

  return manage(actor, async (tx, actorRole) => {
    const [target] = await tx<{ role: Role }[]>`select role from users where id = ${id} for update`;
    if (!target) throw notFound();
    if (!canAssignRole(actorRole, target.role)) throw new HttpError(403, "forbidden", "Seu papel não permite esta alteração.");
    await tx`update users set password_hash = ${hash}, failed_logins = 0, locked_until = null where id = ${id}`;
    await audit(tx, { actorId: actor.id, action: "user.password_reset", targetType: "user", targetId: id, ip });
    return { sessionsRevoked: await endSessions(tx, id, actor.id, ip) };
  });
}

/** Encerra as sessões ativas de uma conta e registra quantas eram; sem nenhuma ativa, não há o que registrar. */
async function endSessions(tx: Tx, userId: string, actorId: string, ip?: string): Promise<number> {
  const ended = await tx`update sessions set revoked_at = now() where user_id = ${userId} and revoked_at is null and expires_at > now()`;
  if (ended.count > 0) {
    await audit(tx, { actorId, action: "auth.sessions_revoked", targetType: "user", targetId: userId, ip, details: { count: ended.count } });
  }
  return ended.count;
}
