import { z } from "zod";
import { apiRoute } from "@/server/http";
import { testCredential } from "@/server/ai/credentials";

/** mode "generation" pode gerar cobrança (mínima): a interface exige confirmação explícita (acknowledgeCost). */
export const POST = apiRoute({
  permission: "admin.access",
  body: z.object({ mode: z.enum(["auth", "generation"]), acknowledgeCost: z.boolean().optional() }),
  rate: { scope: "cred-test", limit: 10, windowSeconds: 600 },
}, async ({ user, params, body, ip }) => {
  if (body.mode === "generation" && !body.acknowledgeCost) return { ok: false, detail: "Confirme que entende que o teste de geração pode gerar cobrança." };
  return testCredential(params.id!, body.mode, user!.id, ip);
});
