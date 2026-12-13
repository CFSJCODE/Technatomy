import { z } from "zod";
import { apiRoute, HttpError } from "@/server/http";
import { withContext } from "@/server/db";
import { audit } from "@/server/audit";

const Body = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  model: z.string().max(80).optional(),
  effort: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
  maxTokens: z.number().int().min(1024).max(128000).optional(),
  enabled: z.boolean().optional(),
});

export const PATCH = apiRoute({ permission: "admin.settings", body: Body }, async ({ user, body, ip }) =>
  withContext({ userId: user!.id, role: user!.role }, async (tx) => {
    if (body.model) {
      const [m] = await tx`select 1 from ai_models where id = ${body.model} and enabled`;
      if (!m) throw new HttpError(400, "bad_model", "Modelo não cadastrado ou desabilitado.");
    }
    const r = await tx`update generation_profiles set model = coalesce(${body.model ?? null}, model), effort = coalesce(${body.effort ?? null}, effort),
      max_tokens = coalesce(${body.maxTokens ?? null}, max_tokens), enabled = coalesce(${body.enabled ?? null}, enabled), updated_at = now() where id = ${body.id}`;
    if (!r.count) throw new HttpError(404, "not_found", "Perfil não encontrado.");
    await audit(tx, { actorId: user!.id, action: "profile.updated", targetType: "generation_profile", targetId: body.id, ip, details: body });
    return { ok: true };
  }));
