import { withContext, asSystem, type DbContext, type Tx } from "../db";
import { getAiSettings, monthSpendUsd } from "./settings";
import { HttpError } from "../http-error";
import { hasActiveCredential } from "./credentials";

export interface EnqueueInput { projectId: string; prompt: string; mode: "create" | "refine"; profile?: string }

/**
 * Enfileira uma geração. Regras de negócio no servidor (não no cliente):
 *  - o projeto precisa ser do usuário (a RLS garante: senão o select volta vazio);
 *  - orçamento mensal global e limite diário por usuário;
 *  - refine exige versão atual; no máximo um job ativo por projeto;
 *  - sem chave da Anthropic cadastrada o pedido é recusado na hora, em vez de falhar depois na fila.
 */
export async function enqueueGeneration(ctx: DbContext & { userId: string }, input: EnqueueInput) {
  return withContext(ctx, async (tx) => {
    const [project] = await tx<{ id: string; owner_id: string; current_version_id: string | null }[]>`
      select id, owner_id, current_version_id from projects where id = ${input.projectId} for update`;
    if (!project || project.owner_id !== ctx.userId) throw new HttpError(404, "not_found", "Projeto não encontrado.");
    if (input.mode === "refine" && !project.current_version_id) throw new HttpError(409, "no_version", "Gere a primeira versão antes de refinar.");

    if (!(await asSystem(hasActiveCredential))) {
      throw new HttpError(409, "no_ai_key", "A chave da API da Anthropic ainda não foi cadastrada. Um administrador cadastra em Admin → Chave de IA.");
    }
    const settings = await asSystem((stx) => getAiSettings(stx));
    const spent = await asSystem((stx) => monthSpendUsd(stx));
    if (spent >= settings.monthlyBudgetUsd) throw new HttpError(402, "budget_exhausted", "O orçamento mensal de IA foi atingido. Um administrador pode ajustá-lo.");
    const [{ n }] = (await tx<{ n: number }[]>`select count(*)::int as n from generation_jobs where user_id = ${ctx.userId} and created_at > now() - interval '1 day'`) as unknown as [{ n: number }];
    if (n >= settings.perUserDailyJobs) throw new HttpError(429, "daily_limit", `Limite diário de ${settings.perUserDailyJobs} gerações atingido.`);
    const active = await tx`select 1 from generation_jobs where project_id = ${project.id} and status in ('queued','running')`;
    if (active.length) throw new HttpError(409, "job_active", "Já existe uma geração em andamento neste projeto.");

    const profile = input.profile ?? settings.defaultProfile;
    // a RLS só mostra perfis habilitados a quem não é administrador; o filtro explícito vale para todos
    const [known] = await tx`select 1 from generation_profiles where id = ${profile} and enabled`;
    if (!known) throw new HttpError(400, "bad_profile", "Este perfil de geração não está disponível. Escolha outro.");
    const [job] = await tx<{ id: string }[]>`
      insert into generation_jobs (project_id, user_id, prompt, mode, base_version_id, profile)
      values (${project.id}, ${ctx.userId}, ${input.prompt}, ${input.mode}, ${input.mode === "refine" ? project.current_version_id : null}, ${profile})
      returning id`;
    await tx`select pg_notify('technatomy_jobs', ${job!.id})`;
    return job!.id;
  });
}

export interface ClaimedJob {
  id: string; project_id: string; user_id: string; prompt: string; mode: "create" | "refine";
  base_version_id: string | null; profile: string; attempts: number; max_attempts: number;
}

/**
 * Reivindica o próximo job com FOR UPDATE SKIP LOCKED (vários executores sem disputa).
 * maxRunning limita quantos jobs rodam ao mesmo tempo no sistema todo; é um limite brando (duas reivindicações
 * simultâneas podem passar juntas pela contagem), suficiente para conter gasto e carga.
 */
export async function claimNextJob(workerId: string, maxRunning?: number): Promise<ClaimedJob | null> {
  const max = maxRunning ?? null;
  const [job] = await asSystem((tx) => tx<ClaimedJob[]>`
    update generation_jobs set status = 'running', locked_by = ${workerId}, locked_at = now(),
      started_at = coalesce(started_at, now()), attempts = attempts + 1
    where id = (
      select id from generation_jobs
      where status = 'queued'
        and (${max}::int is null or (select count(*) from generation_jobs r where r.status = 'running') < ${max}::int)
      order by created_at for update skip locked limit 1)
    returning id, project_id, user_id, prompt, mode, base_version_id, profile, attempts, max_attempts`);
  return job ?? null;
}

/** Jobs presos (worker morreu) voltam para a fila ou falham se esgotaram tentativas. */
export async function recoverStaleJobs(staleSeconds = 1200) {
  return asSystem(async (tx) => {
    const requeued = await tx`update generation_jobs set status = 'queued', locked_by = null, locked_at = null
      where status = 'running' and locked_at < now() - ${staleSeconds} * interval '1 second' and attempts < max_attempts`;
    const failed = await tx`update generation_jobs set status = 'failed', finished_at = now(), error = 'Tempo esgotado no worker.'
      where status = 'running' and locked_at < now() - ${staleSeconds} * interval '1 second' and attempts >= max_attempts`;
    return { requeued: requeued.count, failed: failed.count };
  });
}

export async function recordStep<T>(tx: Tx | null, jobId: string, step: string, fn: () => Promise<{ value: T; status?: "ok" | "warning"; detail?: Record<string, unknown> }>): Promise<T> {
  const [row] = await asSystem((t) => t<{ id: number }[]>`insert into generation_steps (job_id, step, status) values (${jobId}, ${step}, 'running') returning id`);
  void tx;
  try {
    const r = await fn();
    await asSystem((t) => t`update generation_steps set status = ${r.status ?? "ok"}, detail = ${t.json((r.detail ?? {}) as never)}, finished_at = now() where id = ${row!.id}`);
    return r.value;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await asSystem((t) => t`update generation_steps set status = 'error', detail = ${t.json({ error: message.slice(0, 500) })}, finished_at = now() where id = ${row!.id}`);
    throw e;
  }
}
