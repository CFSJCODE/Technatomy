import { z } from "zod";
import { apiRoute } from "@/server/http";
import { withContext } from "@/server/db";
import { listCredentials, storeCredential } from "@/server/ai/credentials";

export const GET = apiRoute({ permission: "admin.access" }, async ({ user }) =>
  ({ credentials: await withContext({ userId: user!.id, role: user!.role }, listCredentials) }));

/** Cadastro/substituição: super_admin + reautenticação recente. A resposta NUNCA inclui a chave. */
export const POST = apiRoute({
  permission: "admin.credentials", sensitive: true,
  body: z.object({ apiKey: z.string().min(20).max(400), label: z.string().trim().min(1).max(80).default("Chave principal") }),
  rate: { scope: "cred-store", limit: 10, windowSeconds: 3600 },
}, async ({ user, body, ip }) => {
  const id = await withContext({ userId: user!.id, role: user!.role }, (tx) => storeCredential(tx, { apiKey: body.apiKey, label: body.label, actorId: user!.id, ip }));
  return { id };
});
