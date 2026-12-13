import { z } from "zod";
import type { Tx } from "../db";

export const AiSettings = z.object({
  defaultProfile: z.string().default("balanced"),
  timeoutMs: z.number().int().min(10_000).max(1_800_000).default(600_000),
  maxRetries: z.number().int().min(0).max(5).default(2),
  maxConcurrentJobs: z.number().int().min(1).max(32).default(2),
  monthlyBudgetUsd: z.number().min(0).max(100_000).default(20),
  alertAtPercent: z.number().int().min(1).max(100).default(80),
  perUserDailyJobs: z.number().int().min(1).max(10_000).default(20),
  repairAttempts: z.number().int().min(0).max(2).default(1),
  language: z.string().default("português do Brasil"),
});
export type AiSettings = z.infer<typeof AiSettings>;

export async function getAiSettings(tx: Tx): Promise<AiSettings> {
  const [row] = await tx<{ value: unknown }[]>`select value from system_settings where key = 'ai'`;
  return AiSettings.parse(row?.value ?? {});
}

export async function monthSpendUsd(tx: Tx): Promise<number> {
  const [r] = await tx<{ total: string | null }[]>`select sum(cost_usd)::text as total from usage_events where created_at >= date_trunc('month', now())`;
  return Number(r?.total ?? 0);
}
