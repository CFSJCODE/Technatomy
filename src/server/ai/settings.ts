import { z } from "zod";
import { withContext, type Tx } from "../db";
import { audit } from "../audit";
import { HttpError } from "../http-error";
import type { Actor } from "../projects";

/** As regras de cada configuração, escritas uma vez: valem para o valor guardado e para o pedido de alteração. */
const RULES = {
  defaultProfile: z.string(),
  timeoutMs: z.number().int().min(10_000).max(1_800_000),
  maxRetries: z.number().int().min(0).max(5),
  maxConcurrentJobs: z.number().int().min(1).max(32),
  monthlyBudgetUsd: z.number().min(0).max(100_000),
  alertAtPercent: z.number().int().min(1).max(100),
  perUserDailyJobs: z.number().int().min(1).max(10_000),
  repairAttempts: z.number().int().min(0).max(2),
  language: z.string(),
};

/** As configurações como o resto do sistema as lê: o que não está guardado vale o padrão. */
export const AiSettings = z.object({
  defaultProfile: RULES.defaultProfile.default("balanced"),
  timeoutMs: RULES.timeoutMs.default(600_000),
  maxRetries: RULES.maxRetries.default(2),
  maxConcurrentJobs: RULES.maxConcurrentJobs.default(2),
  monthlyBudgetUsd: RULES.monthlyBudgetUsd.default(20),
  alertAtPercent: RULES.alertAtPercent.default(80),
  perUserDailyJobs: RULES.perUserDailyJobs.default(20),
  repairAttempts: RULES.repairAttempts.default(1),
  language: RULES.language.default("português do Brasil"),
});
export type AiSettings = z.infer<typeof AiSettings>;
export type AiSettingKey = keyof AiSettings;

/**
 * O corpo de um pedido de alteração: as mesmas regras, sem padrão. `AiSettings.partial()` não serve para isso,
 * porque continua preenchendo o padrão de cada configuração que o pedido não mandou.
 *
 * O idioma tem regras a mais na entrada, porque ocupa uma linha do texto enviado ao modelo em toda geração: sem os
 * espaços das pontas, de 2 a 60 caracteres, e nenhum caractere de controle (uma quebra de linha abriria outra linha
 * naquele texto; o caractere nulo o banco nem guarda). A leitura do valor guardado continua aceitando qualquer texto.
 */
const languageInput = RULES.language.trim().min(2).max(60).regex(/^\P{Cc}*$/u, "Use um texto de uma linha só, sem caracteres de controle.");
export const AiSettingsPatch = z.object({ ...RULES, language: languageInput }).partial();
export type AiSettingsPatch = z.infer<typeof AiSettingsPatch>;

export async function getAiSettings(tx: Tx): Promise<AiSettings> {
  const [row] = await tx<{ value: unknown }[]>`select value from system_settings where key = 'ai'`;
  return AiSettings.parse(row?.value ?? {});
}

/**
 * Grava as configurações que o pedido mandou e, na mesma transação, o registro de auditoria com o valor
 * anterior e o novo de cada uma que mudou de fato. O que o pedido não mandou fica como está guardado.
 */
export async function updateAiSettings(actor: Actor, patch: AiSettingsPatch, ip?: string): Promise<{ ai: AiSettings; changed: AiSettingKey[] }> {
  const wanted = definedOnly(patch);
  if (Object.keys(wanted).length === 0) throw new HttpError(400, "empty_patch", "Nada para alterar.");

  return withContext({ userId: actor.id, role: actor.role }, async (tx) => {
    // Trava de transação: de duas gravações simultâneas, a segunda só lê depois de a primeira gravar. Assim
    // nenhuma devolve o que a outra alterou, e a auditoria não registra um "de → para" errado. Uma trava de
    // linha não bastaria, porque a linha pode ainda não existir.
    await tx`select pg_advisory_xact_lock(hashtext('technatomy:settings:ai'))`;
    const [row] = await tx<{ value: Record<string, unknown> }[]>`select value from system_settings where key = 'ai'`;
    const kept = row?.value ?? {};
    const before = AiSettings.parse(kept);
    const ai = AiSettings.parse({ ...before, ...wanted });
    const changed = (Object.keys(before) as AiSettingKey[]).filter((k) => before[k] !== ai[k]);
    if (changed.length === 0) return { ai, changed };

    // O perfil padrão só é conferido quando muda: se o perfil guardado for desabilitado depois, as outras
    // configurações continuam podendo ser alteradas.
    if (changed.includes("defaultProfile")) {
      const [profile] = await tx<{ enabled: boolean }[]>`select enabled from generation_profiles where id = ${ai.defaultProfile}`;
      if (!profile?.enabled) throw new HttpError(400, "bad_default_profile", "Perfil não cadastrado ou desabilitado.");
    }

    const value = { ...kept, ...Object.fromEntries(changed.map((k) => [k, ai[k]])) };
    await tx`insert into system_settings (key, value, updated_by, updated_at) values ('ai', ${tx.json(value as never)}, ${actor.id}, now())
      on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
    await audit(tx, {
      actorId: actor.id, action: "settings.updated", targetType: "system_setting", targetId: "ai", ip,
      details: { changes: Object.fromEntries(changed.map((k) => [k, { from: before[k], to: ai[k] }])) },
    });
    return { ai, changed };
  });
}

/** Uma configuração ausente e uma configuração `undefined` são a mesma coisa: "não mexa". */
function definedOnly(patch: AiSettingsPatch): AiSettingsPatch {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
}

export async function monthSpendUsd(tx: Tx): Promise<number> {
  const [r] = await tx<{ total: string | null }[]>`select sum(cost_usd)::text as total from usage_events where created_at >= date_trunc('month', now())`;
  return Number(r?.total ?? 0);
}
