import { apiRoute, HttpError } from "@/server/http";
import { withContext } from "@/server/db";
import { INLINE_STALE_SECONDS, kickInlineRunner } from "@/server/ai/runner";

// Esta rota pode hospedar uma geração no modo inline (ver abaixo), então herda o mesmo teto de tempo.
export const maxDuration = 300;

export const GET = apiRoute({}, async ({ user, params }) => {
  if (!/^[0-9a-f-]{36}$/.test(params.id ?? "")) throw new HttpError(404, "not_found", "Job não encontrado.");
  const { stalled, job, steps } = await withContext({ userId: user!.id, role: user!.role }, async (tx) => {
    const [row] = await tx`select id, project_id, status, mode, error, attempts, result_version_id, created_at, started_at, finished_at,
      (status = 'queued' or (status = 'running' and locked_at < now() - ${INLINE_STALE_SECONDS} * interval '1 second')) as stalled
      from generation_jobs where id = ${params.id!}`;
    if (!row) throw new HttpError(404, "not_found", "Job não encontrado.");
    const { stalled, ...job } = row;
    const steps = await tx`select step, status, detail, started_at, finished_at from generation_steps where job_id = ${params.id!} order by id`;
    return { stalled: !!stalled, job, steps };
  });
  // Auto-recuperação do modo inline: se o job está na fila (ou preso numa função que já morreu), esta consulta
  // dispara o executor. O claim é atômico, então consultas repetidas não duplicam o trabalho.
  // Fica fora da transação: after() depende do contexto assíncrono da requisição.
  if (stalled) kickInlineRunner();
  return { job, steps };
});
