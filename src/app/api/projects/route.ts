import { z } from "zod";
import { apiRoute } from "@/server/http";
import { withContext } from "@/server/db";
import { audit } from "@/server/audit";

export const GET = apiRoute({}, async ({ user }) => {
  const rows = await withContext({ userId: user!.id, role: user!.role }, (tx) => tx`
    select p.id, p.title, p.description, p.domain, p.visibility, p.tags, p.updated_at, p.owner_id = ${user!.id} as mine,
      v.version as current_version,
      (select status from generation_jobs j where j.project_id = p.id order by created_at desc limit 1) as last_job_status
    from projects p left join scene_versions v on v.id = p.current_version_id
    order by (p.owner_id = ${user!.id}) desc, p.updated_at desc limit 200`);
  return { projects: rows };
});

const Create = z.object({ title: z.string().trim().min(1).max(160).optional(), description: z.string().max(2000).optional() });

export const POST = apiRoute({ permission: "project.create", body: Create, rate: { scope: "project-create", limit: 30, windowSeconds: 3600 } }, async ({ user, body, ip }) => {
  const [p] = await withContext({ userId: user!.id, role: user!.role }, async (tx) => {
    const r = await tx<{ id: string }[]>`insert into projects (owner_id, title, description) values (${user!.id}, ${body.title ?? "Novo projeto"}, ${body.description ?? ""}) returning id`;
    await audit(tx, { actorId: user!.id, action: "project.created", targetType: "project", targetId: r[0]!.id, ip });
    return r;
  });
  return { id: p!.id };
});
