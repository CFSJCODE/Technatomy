import { apiRoute } from "@/server/http";
import { withContext } from "@/server/db";
import { AiSettings, getAiSettings } from "@/server/ai/settings";
import { audit } from "@/server/audit";

export const GET = apiRoute({ permission: "admin.access" }, async ({ user }) =>
  withContext({ userId: user!.id, role: user!.role }, async (tx) => ({
    ai: await getAiSettings(tx),
    models: await tx`select id, display_name, enabled, input_usd_per_mtok::float as input_price, output_usd_per_mtok::float as output_price, max_input_tokens, max_output_tokens, source, updated_at from ai_models order by id`,
    profiles: await tx`select id, name, description, model, effort, max_tokens, enabled from generation_profiles order by max_tokens`,
    flags: await tx`select key, enabled, description from feature_flags order by key`,
  })));

export const PATCH = apiRoute({ permission: "admin.settings", body: AiSettings.partial() }, async ({ user, body, ip }) =>
  withContext({ userId: user!.id, role: user!.role }, async (tx) => {
    const next = AiSettings.parse({ ...(await getAiSettings(tx)), ...body });
    await tx`insert into system_settings (key, value, updated_by, updated_at) values ('ai', ${tx.json(next as never)}, ${user!.id}, now())
      on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
    await audit(tx, { actorId: user!.id, action: "settings.updated", ip, details: body });
    return { ai: next };
  }));
