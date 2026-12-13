import { apiRoute } from "@/server/http";
import { syncModels } from "@/server/ai/credentials";
import { describeApiError } from "@/server/ai/credentials";

export const POST = apiRoute({ permission: "admin.settings", rate: { scope: "models-sync", limit: 6, windowSeconds: 600 } }, async ({ user }) => {
  try { return { ok: true, count: await syncModels(user!.id) }; }
  catch (e) { return { ok: false, detail: describeApiError(e) }; }
});
