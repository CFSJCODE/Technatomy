import { z } from "zod";
import { apiRoute, HttpError } from "@/server/http";
import { withContext } from "@/server/db";
import { audit } from "@/server/audit";

const uuid = z.string().uuid();

export const GET = apiRoute({}, async ({ user, params }) => {
  if (!uuid.safeParse(params.id).success) throw new HttpError(404, "not_found", "Projeto não encontrado.");
  return withContext({ userId: user!.id, role: user!.role }, async (tx) => {
    const [project] = await tx`select p.id, p.title, p.description, p.domain, p.visibility, p.tags, p.license, p.owner_id = ${user!.id} as mine,
      p.current_version_id, p.created_at, p.updated_at from projects p where p.id = ${params.id!}`;
    if (!project) throw new HttpError(404, "not_found", "Projeto não encontrado.");
    const versions = await tx`select id, version, source, message, created_at, validation->'stats' as stats from scene_versions where project_id = ${params.id!} order by version desc limit 100`;
    const [current] = project.current_version_id ? await tx`select tsf, validation from scene_versions where id = ${project.current_version_id}` : [];
    const jobs = project.mine ? await tx`select id, status, mode, prompt, error, created_at, finished_at from generation_jobs where project_id = ${params.id!} order by created_at desc limit 20` : [];
    return { project, versions, current: current ?? null, jobs };
  });
});

const Patch = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(2000).optional(),
  visibility: z.enum(["private", "public"]).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
  currentVersionId: z.string().uuid().optional(),
});

export const PATCH = apiRoute({ permission: "project.create", body: Patch }, async ({ user, params, body, ip }) => {
  return withContext({ userId: user!.id, role: user!.role }, async (tx) => {
    if (body.currentVersionId) {
      const [v] = await tx`select 1 from scene_versions where id = ${body.currentVersionId} and project_id = ${params.id!}`;
      if (!v) throw new HttpError(400, "bad_version", "Versão não pertence ao projeto.");
    }
    const r = await tx`update projects set
      title = coalesce(${body.title ?? null}, title), description = coalesce(${body.description ?? null}, description),
      visibility = coalesce(${body.visibility ?? null}, visibility), tags = coalesce(${body.tags ?? null}, tags),
      current_version_id = coalesce(${body.currentVersionId ?? null}, current_version_id), updated_at = now()
      where id = ${params.id!} and owner_id = ${user!.id}`;
    if (!r.count) throw new HttpError(404, "not_found", "Projeto não encontrado.");
    await audit(tx, { actorId: user!.id, action: "project.updated", targetType: "project", targetId: params.id!, ip, details: { fields: Object.keys(body) } });
    return { ok: true };
  });
});

export const DELETE = apiRoute({ permission: "project.create" }, async ({ user, params, ip }) => {
  return withContext({ userId: user!.id, role: user!.role }, async (tx) => {
    const r = await tx`update projects set deleted_at = now() where id = ${params.id!} and (owner_id = ${user!.id} or ${user!.role} in ('admin','super_admin'))`;
    if (!r.count) throw new HttpError(404, "not_found", "Projeto não encontrado.");
    await audit(tx, { actorId: user!.id, action: "project.deleted", targetType: "project", targetId: params.id!, ip });
    return { ok: true };
  });
});
