import { z } from "zod";
import { apiRoute } from "@/server/http";
import { updateProfile } from "@/server/ai/profiles";
import { MAX_TOKENS, MIN_TOKENS } from "@/lib/profile-form";

const Body = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  model: z.string().min(1).max(80).optional(),
  effort: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
  maxTokens: z.number().int().min(MIN_TOKENS).max(MAX_TOKENS).optional(),
  enabled: z.boolean().optional(),
});

/** Edita um perfil de geração. As regras (modelo habilitado, limite que o modelo aceita, auditoria) ficam em updateProfile. */
export const PATCH = apiRoute({ permission: "admin.settings", body: Body }, async ({ user, body, ip }) => {
  const { id, ...patch } = body;
  return updateProfile({ id: user!.id, role: user!.role }, id, patch, ip);
});
