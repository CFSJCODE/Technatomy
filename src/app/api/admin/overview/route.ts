import { apiRoute } from "@/server/http";
import { withContext } from "@/server/db";
import { getAiSettings, monthSpendUsd } from "@/server/ai/settings";

/** Métricas reais (consultas ao banco); nada aqui é dado de demonstração. */
export const GET = apiRoute({ permission: "admin.access" }, async ({ user }) =>
  withContext({ userId: user!.id, role: user!.role }, async (tx) => {
    const [counts] = await tx`select
      (select count(*)::int from users) as users,
      (select count(*)::int from users where status = 'blocked') as blocked_users,
      (select count(*)::int from projects where deleted_at is null) as projects,
      (select count(*)::int from generation_jobs where status in ('queued','running')) as active_jobs,
      (select count(*)::int from generation_jobs where created_at > now() - interval '30 days') as jobs_30d,
      (select count(*)::int from generation_jobs where status = 'failed' and created_at > now() - interval '30 days') as failed_30d,
      (select coalesce(sum(input_tokens + output_tokens), 0)::bigint from usage_events where created_at >= date_trunc('month', now())) as tokens_month,
      (select round(avg(latency_ms))::int from usage_events where ok and kind <> 'credential_test' and created_at > now() - interval '30 days') as avg_latency_ms,
      (select status from ai_credentials where revoked_at is null order by created_at desc limit 1) as credential_status`;
    const settings = await getAiSettings(tx);
    const spent = await monthSpendUsd(tx);
    const byModel = await tx`select model, count(*)::int as calls, sum(input_tokens)::bigint as input, sum(output_tokens)::bigint as output, sum(cost_usd)::float as cost
      from usage_events where created_at >= date_trunc('month', now()) group by model order by cost desc`;
    const recentErrors = await tx`select j.id, j.error, j.finished_at, u.email from generation_jobs j join users u on u.id = j.user_id
      where j.status = 'failed' order by j.finished_at desc nulls last limit 10`;
    return {
      counts, byModel, recentErrors,
      budget: { monthlyUsd: settings.monthlyBudgetUsd, spentUsd: spent, alert: spent >= settings.monthlyBudgetUsd * settings.alertAtPercent / 100 },
    };
  }));
