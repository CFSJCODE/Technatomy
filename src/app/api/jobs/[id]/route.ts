import { apiRoute, HttpError } from "@/server/http";
import { withContext } from "@/server/db";

export const GET = apiRoute({}, async ({ user, params }) => {
  if (!/^[0-9a-f-]{36}$/.test(params.id ?? "")) throw new HttpError(404, "not_found", "Job não encontrado.");
  return withContext({ userId: user!.id, role: user!.role }, async (tx) => {
    const [job] = await tx`select id, project_id, status, mode, error, attempts, result_version_id, created_at, started_at, finished_at from generation_jobs where id = ${params.id!}`;
    if (!job) throw new HttpError(404, "not_found", "Job não encontrado.");
    const steps = await tx`select step, status, detail, started_at, finished_at from generation_steps where job_id = ${params.id!} order by id`;
    return { job, steps };
  });
});
