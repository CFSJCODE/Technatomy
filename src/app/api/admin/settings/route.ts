import { apiRoute } from "@/server/http";
import { withContext } from "@/server/db";
import { AiSettingsPatch, getAiSettings, updateAiSettings } from "@/server/ai/settings";

export const GET = apiRoute({ permission: "admin.access" }, async ({ user }) =>
  withContext({ userId: user!.id, role: user!.role }, async (tx) => ({
    ai: await getAiSettings(tx),
    models: await tx`select id, display_name, enabled, input_usd_per_mtok::float as input_price, output_usd_per_mtok::float as output_price, max_input_tokens, max_output_tokens, source, updated_at from ai_models order by id`,
    profiles: await tx`select id, name, description, model, effort, max_tokens, enabled from generation_profiles order by max_tokens`,
    flags: await tx`select key, enabled, description from feature_flags order by key`,
  })));

/** Altera as configurações de IA que o pedido mandar. As regras (o que muda, auditoria) ficam em updateAiSettings. */
export const PATCH = apiRoute({ permission: "admin.settings", body: AiSettingsPatch }, async ({ user, body, ip }) =>
  updateAiSettings({ id: user!.id, role: user!.role }, body, ip));
