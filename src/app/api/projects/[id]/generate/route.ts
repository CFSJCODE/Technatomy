import { z } from "zod";
import { apiRoute } from "@/server/http";
import { enqueueGeneration } from "@/server/ai/jobs";

const Body = z.object({
  prompt: z.string().trim().min(3).max(4000),
  mode: z.enum(["create", "refine"]).default("create"),
  profile: z.string().regex(/^[a-z0-9_-]{1,40}$/).optional(),
});

export const POST = apiRoute({ permission: "project.generate", body: Body, rate: { scope: "generate", limit: 10, windowSeconds: 600 } },
  async ({ user, params, body }) => ({ jobId: await enqueueGeneration({ userId: user!.id, role: user!.role }, { projectId: params.id!, ...body }) }));
