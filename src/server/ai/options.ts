import { asSystem, type Tx } from "../db";
import { getAiSettings } from "./settings";
import { callTimeLimitSeconds } from "./runner";
import type { Effort } from "./generator";

export interface GenerationOptions {
  /** Perfis habilitados, do mais leve para o mais pesado. */
  profiles: { id: string; name: string; modelName: string; effort: Effort }[];
  defaultProfile: string;
  /** Tempo que uma geração tem para terminar neste ambiente; null quando não há limite. */
  timeLimitSeconds: number | null;
}

/**
 * Opções de geração para quem vai gerar. `tx` é o contexto do próprio usuário: a RLS já limita a leitura
 * a perfis e modelos habilitados. Só o perfil padrão vem das configurações, que são administrativas.
 */
export async function getGenerationOptions(tx: Tx): Promise<GenerationOptions> {
  const profiles = await tx<{ id: string; name: string; model_name: string; effort: Effort }[]>`
    select p.id, p.name, coalesce(m.display_name, p.model) as model_name, p.effort
    from generation_profiles p left join ai_models m on m.id = p.model
    where p.enabled order by p.max_tokens, p.id`;
  const { defaultProfile } = await asSystem(getAiSettings);
  return {
    profiles: profiles.map((p) => ({ id: p.id, name: p.name, modelName: p.model_name, effort: p.effort })),
    defaultProfile, timeLimitSeconds: callTimeLimitSeconds(),
  };
}
