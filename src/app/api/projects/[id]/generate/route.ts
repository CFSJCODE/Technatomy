import { z } from "zod";
import { apiRoute } from "@/server/http";
import { enqueueGeneration } from "@/server/ai/jobs";
import { kickInlineRunner } from "@/server/ai/runner";

// No modo inline a geração roda nesta função depois da resposta (ver src/server/ai/runner.ts).
export const maxDuration = 300;

const Body = z.object({
  prompt: z.string().trim().min(3).max(4000),
  mode: z.enum(["create", "refine"]).default("create"),
  profile: z.string().regex(/^[a-z0-9_-]{1,40}$/).optional(),
});

export const POST = apiRoute({ permission: "project.generate", body: Body, rate: { scope: "generate", limit: 10, windowSeconds: 600 } },
  async ({ user, params, body }) => {
    const jobId = await enqueueGeneration({ userId: user!.id, role: user!.role }, { projectId: params.id!, ...body });
    kickInlineRunner();
    return { jobId };
  });
