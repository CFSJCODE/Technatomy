import postgres from "postgres";
import { asSystem, withContext, type Role } from "./db";
import { audit } from "./audit";
import { HttpError } from "./http-error";
import { pendingMigrations } from "./schema-level";

/** Quem age. Vem sempre da sessão resolvida no servidor, nunca do corpo da requisição. */
export interface Actor { id: string; role: Role }

export interface ProjectPatch {
  title?: string; description?: string; visibility?: "private" | "public"; tags?: string[]; currentVersionId?: string;
}

const notFound = () => new HttpError(404, "not_found", "Projeto não encontrado.");
const isAdmin = (role: Role) => role === "admin" || role === "super_admin";

export async function createProject(actor: Actor, input: { title?: string; description?: string }, ip?: string): Promise<string> {
  return withContext({ userId: actor.id, role: actor.role }, async (tx) => {
    const [p] = await tx<{ id: string }[]>`insert into projects (owner_id, title, description)
      values (${actor.id}, ${input.title ?? "Novo projeto"}, ${input.description ?? ""}) returning id`;
    await audit(tx, { actorId: actor.id, action: "project.created", targetType: "project", targetId: p!.id, ip });
    return p!.id;
  });
}

/** Só o dono edita. Administradores enxergam projetos alheios (moderação), mas não os reescrevem por aqui. */
export async function updateProject(actor: Actor, projectId: string, patch: ProjectPatch, ip?: string): Promise<void> {
  await withContext({ userId: actor.id, role: actor.role }, async (tx) => {
    if (patch.currentVersionId) {
      const [v] = await tx`select 1 from scene_versions where id = ${patch.currentVersionId} and project_id = ${projectId}`;
      if (!v) throw new HttpError(400, "bad_version", "Versão não pertence ao projeto.");
    }
    const r = await tx`update projects set
      title = coalesce(${patch.title ?? null}, title), description = coalesce(${patch.description ?? null}, description),
      visibility = coalesce(${patch.visibility ?? null}, visibility), tags = coalesce(${patch.tags ?? null}, tags),
      current_version_id = coalesce(${patch.currentVersionId ?? null}, current_version_id), updated_at = now()
      where id = ${projectId} and owner_id = ${actor.id}`;
    if (!r.count) throw notFound();
    await audit(tx, { actorId: actor.id, action: "project.updated", targetType: "project", targetId: projectId, ip, details: { fields: Object.keys(patch) } });
  });
}

/**
 * Exclusão lógica: o projeto vai para a lixeira (deleted_at) e some de todas as consultas normais.
 *
 * O escopo de lixeira (trash) é obrigatório aqui: um UPDATE com WHERE faz o PostgreSQL aplicar a política
 * de SELECT também à linha nova, e a política normal de leitura exige deleted_at is null. Sem o escopo,
 * o banco recusa a própria exclusão (ver db/migrations/0003_user_flows_rls.sql).
 *
 * A autorização vale em duas camadas: a condição explícita abaixo e a política de UPDATE da RLS.
 */
export async function softDeleteProject(actor: Actor, projectId: string, ip?: string): Promise<void> {
  try {
    await withContext({ userId: actor.id, role: actor.role, trash: true }, async (tx) => {
      const r = await tx`update projects set deleted_at = now()
        where id = ${projectId} and deleted_at is null and (owner_id = ${actor.id} or ${isAdmin(actor.role)})`;
      if (!r.count) throw notFound();
      // uma geração ainda na fila gastaria créditos de IA com um projeto que já não existe para o usuário
      const cancelled = await tx`update generation_jobs set status = 'cancelled', finished_at = now(), error = 'Projeto excluído antes da geração.'
        where project_id = ${projectId} and status = 'queued'`;
      await audit(tx, { actorId: actor.id, action: "project.deleted", targetType: "project", targetId: projectId, ip, details: { cancelledJobs: cancelled.count } });
    });
  } catch (e) {
    // 42501 = violação de RLS. Se a migração da lixeira ainda não chegou a este banco, a causa é essa,
    // e quem pediu a exclusão recebe a explicação em vez de um erro interno.
    if (e instanceof postgres.PostgresError && e.code === "42501"
      && (await asSystem(pendingMigrations)).some((m) => m.name === "0003_user_flows_rls")) {
      throw new HttpError(503, "schema_outdated",
        "A exclusão de projetos depende de uma atualização do banco de dados que ainda não foi aplicada neste ambiente. Um administrador vê o que falta em Admin → Visão geral.");
    }
    throw e;
  }
}
